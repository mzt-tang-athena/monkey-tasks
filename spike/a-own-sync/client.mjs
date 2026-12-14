import { open, Clock, applyCell, inTx, toCells, rowOf, detId } from "./core.mjs";

/**
 * A device. Every write is one transaction: it applies each cell to the
 * tables and appends it to the change log. Push and pull move the log.
 */
export class Client {
  constructor(file, node, { now = Date.now, sync = "NORMAL" } = {}) {
    this.db = open(file, { sync });
    this.node = node;
    this.now = now;
    this.clock = new Clock(this.db, node, now);
  }
  close() { this.db.close(); }

  /** Cells written inside the caller's transaction. */
  writeCells(tbl, row, patch) {
    const ins = this.db.prepare("INSERT OR IGNORE INTO log(hlc,tbl,row,col,val,node) VALUES(?,?,?,?,?,?)");
    for (const [col, val] of Object.entries(toCells(tbl, patch))) {
      const hlc = this.clock.tick();
      applyCell(this.db, { hlc, tbl, row, col, val });
      ins.run(hlc, tbl, row, col, val, this.node);
    }
  }

  set(tbl, row, patch) {
    return inTx(this.db, () => this.writeCells(tbl, row, patch));
  }

  /**
   * A tick: complete the task and, for a repeat, make its next
   * occurrence. One transaction, so a kill leaves both or neither.
   * The next row's id comes from the task's id, so two devices that
   * tick one task offline make one next row and the cells merge.
   */
  tick(id, { at, nextDue = null, hook = null } = {}) {
    return inTx(this.db, () => {
      const t = rowOf(this.db, "tasks", id);
      if (!t || t.completed) return { changed: false };
      let nextId = null;
      if (t.recurrence && nextDue) {
        nextId = detId("next", id);
        this.writeCells("tasks", nextId, {
          kind: t.kind, name: `${t.title ?? t.name} ${nextDue.slice(0, 10)}`, title: t.title ?? t.name,
          created: at, due: nextDue, recurrence: t.recurrence, previous: id,
          reminders: t.reminders, list: t.list, alertWeight: t.alertWeight,
          body: t.body, extra: t.extra, deleted: 0,
        });
        hook?.("after-next");
      }
      this.writeCells("tasks", id, { completed: at });
      hook?.("after-complete");
      return { changed: true, nextId };
    });
  }

  find(tbl, where, ...args) {
    return this.db.prepare(`SELECT id FROM ${tbl} WHERE ${where}`).all(...args).map((r) => r.id);
  }

  async push(url, token = "spike") {
    const rows = this.db.prepare("SELECT hlc,tbl,row,col,val,node FROM log WHERE pushed=0 ORDER BY hlc").all();
    if (!rows.length) return 0;
    const res = await fetch(`${url}/push`, { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify({ node: this.node, changes: rows }) });
    if (!res.ok) throw new Error(`push ${res.status}`);
    inTx(this.db, () => {
      const up = this.db.prepare("UPDATE log SET pushed=1 WHERE hlc=? AND tbl=? AND row=? AND col=?");
      for (const r of rows) up.run(r.hlc, r.tbl, r.row, r.col);
    });
    return rows.length;
  }

  async pull(url, token = "spike") {
    const m = this.db.prepare("SELECT v FROM meta WHERE k='cursor'").get();
    const since = m ? Number(m.v) : 0;
    const res = await fetch(`${url}/pull?since=${since}&node=${this.node}`, { headers: { authorization: `Bearer ${token}` } });
    if (!res.ok) throw new Error(`pull ${res.status}`);
    const { changes, seq } = await res.json();
    inTx(this.db, () => {
      let applied = 0;
      for (const c of changes) { this.clock.seen(c.hlc); if (applyCell(this.db, c)) applied++; }
      this.db.prepare("INSERT INTO meta(k,v) VALUES('cursor',?) ON CONFLICT(k) DO UPDATE SET v=excluded.v").run(String(seq));
      this.lastApplied = applied;
    });
    return changes.length;
  }

  async syncWith(url) { const p = await this.push(url); const l = await this.pull(url); return { pushed: p, pulled: l }; }
}
