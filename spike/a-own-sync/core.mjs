import { DatabaseSync } from "node:sqlite";
import crypto from "node:crypto";

export const TASK_COLS = [
  "kind", "name", "title", "created", "due", "completed", "recurrence",
  "previous", "reminders", "list_id", "ord", "alert_weight", "status",
  "series", "blocked_by", "after_links", "body", "extra", "deleted",
];
export const LIST_COLS = ["name", "created", "body", "extra", "deleted"];
export const COLS = { tasks: TASK_COLS, lists: LIST_COLS };

const DDL = `
CREATE TABLE IF NOT EXISTS tasks(
  id TEXT PRIMARY KEY, kind TEXT, name TEXT, title TEXT, created TEXT, due TEXT,
  completed TEXT, recurrence TEXT, previous TEXT, reminders TEXT, list_id TEXT,
  ord INTEGER, alert_weight TEXT, status TEXT, series TEXT, blocked_by TEXT,
  after_links TEXT, body TEXT, extra TEXT, deleted INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS lists(
  id TEXT PRIMARY KEY, name TEXT, created TEXT, body TEXT, extra TEXT,
  deleted INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS clock(
  tbl TEXT, row TEXT, col TEXT, hlc TEXT, PRIMARY KEY(tbl,row,col)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS log(
  hlc TEXT, tbl TEXT, row TEXT, col TEXT, val TEXT, node TEXT,
  pushed INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(hlc,tbl,row,col)) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS log_unpushed ON log(pushed) WHERE pushed=0;
CREATE TABLE IF NOT EXISTS meta(k TEXT PRIMARY KEY, v TEXT) WITHOUT ROWID;
`;

export function open(file, { sync = "NORMAL" } = {}) {
  const db = new DatabaseSync(file);
  db.exec(`PRAGMA journal_mode=WAL; PRAGMA synchronous=${sync}; PRAGMA busy_timeout=5000;`);
  db.exec(DDL);
  return db;
}

const pad = (n, w) => String(n).padStart(w, "0");
export const hlcString = (ms, counter, node) => `${pad(ms, 13)}-${pad(counter.toString(16), 4)}-${node}`;
export const parseHlc = (s) => ({ ms: Number(s.slice(0, 13)), counter: parseInt(s.slice(14, 18), 16), node: s.slice(19) });

export const detId = (...parts) =>
  crypto.createHash("sha1").update(parts.join("|")).digest("hex").slice(0, 20);

/**
 * A hybrid logical clock. It never goes backwards, and after it sees a
 * remote stamp every later local stamp sorts after it.
 */
export class Clock {
  constructor(db, node, now = Date.now) {
    this.db = db; this.node = node; this.now = now;
    const m = db.prepare("SELECT v FROM meta WHERE k='hlc'").get();
    const [ms, c] = m ? JSON.parse(m.v) : [0, 0];
    this.ms = ms; this.counter = c;
  }
  tick() {
    const wall = this.now();
    if (wall > this.ms) { this.ms = wall; this.counter = 0; } else this.counter++;
    this.save();
    return hlcString(this.ms, this.counter, this.node);
  }
  seen(remote) {
    const r = parseHlc(remote);
    if (r.ms > this.ms || (r.ms === this.ms && r.counter > this.counter)) {
      this.ms = r.ms; this.counter = r.counter; this.save();
    }
  }
  save() {
    this.db.prepare("INSERT INTO meta(k,v) VALUES('hlc',?) ON CONFLICT(k) DO UPDATE SET v=excluded.v").run(JSON.stringify([this.ms, this.counter]));
  }
}

const stmts = new WeakMap();
function sql(db, text) {
  let m = stmts.get(db);
  if (!m) stmts.set(db, (m = new Map()));
  let s = m.get(text);
  if (!s) m.set(text, (s = db.prepare(text)));
  return s;
}

/**
 * Apply one cell change by last write wins. The change wins when its
 * stamp is later than the stamp the cell already holds. A stamp is
 * unique, so two replicas that see the same changes end equal.
 */
export function applyCell(db, { hlc, tbl, row, col, val }) {
  if (!COLS[tbl]?.includes(col)) throw new Error(`bad column ${tbl}.${col}`);
  const have = sql(db, "SELECT hlc FROM clock WHERE tbl=? AND row=? AND col=?").get(tbl, row, col);
  if (have && have.hlc >= hlc) return false;
  sql(db, `INSERT OR IGNORE INTO ${tbl}(id) VALUES(?)`).run(row);
  const v = val == null ? null : JSON.parse(val);
  sql(db, `UPDATE ${tbl} SET ${col}=? WHERE id=?`).run(v !== null && typeof v === "object" ? JSON.stringify(v) : v, row);
  sql(db, "INSERT INTO clock(tbl,row,col,hlc) VALUES(?,?,?,?) ON CONFLICT(tbl,row,col) DO UPDATE SET hlc=excluded.hlc").run(tbl, row, col, hlc);
  return true;
}

export function inTx(db, fn) {
  db.exec("BEGIN IMMEDIATE");
  try { const r = fn(); db.exec("COMMIT"); return r; }
  catch (e) { db.exec("ROLLBACK"); throw e; }
}

const asDb = (v) => (v == null ? null : typeof v === "object" ? JSON.stringify(v) : v);

/** The row object the spike's markdown code understands. */
export function rowOf(db, tbl, id) {
  const r = db.prepare(`SELECT * FROM ${tbl} WHERE id=?`).get(id);
  if (!r) return null;
  const j = (s, d) => (s == null ? d : JSON.parse(s));
  return tbl === "tasks"
    ? { id: r.id, kind: r.kind, name: r.name, title: r.title, created: r.created, due: r.due,
        completed: r.completed, recurrence: r.recurrence, previous: r.previous,
        reminders: j(r.reminders, []), list: r.list_id, order: r.ord, alertWeight: r.alert_weight,
        status: r.status, series: r.series, blockedBy: j(r.blocked_by, []), after: j(r.after_links, []),
        body: r.body ?? "", extra: j(r.extra, {}), deleted: r.deleted }
    : { id: r.id, name: r.name, created: r.created, body: r.body ?? "", extra: j(r.extra, {}), deleted: r.deleted };
}

export function toCells(tbl, patch) {
  const out = {};
  for (const [k, v] of Object.entries(patch)) {
    const col = { list: "list_id", order: "ord", alertWeight: "alert_weight", blockedBy: "blocked_by", after: "after_links" }[k] ?? k;
    out[col] = JSON.stringify(v == null ? null : v);
  }
  return out;
}
export { asDb };
