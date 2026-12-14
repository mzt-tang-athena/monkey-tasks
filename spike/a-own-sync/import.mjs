import fs from "node:fs";
import { readVault } from "../common/notes.mjs";
import { detId, inTx } from "./core.mjs";
import { Client } from "./client.mjs";

/**
 * Read the vault (read only) into a client. Ids come from the note's
 * path, so importing twice, on two devices, makes the same rows and the
 * cells merge instead of doubling.
 */
export function importVault(client, root) {
  const v = readVault(root);
  const listId = new Map(v.lists.map((l) => [l.name, detId("list", l.file)]));
  const taskId = new Map(v.tasks.map((t) => [t.name, detId("task", t.file)]));
  const stats = { files: v.files, tasks: v.tasks.length, lists: v.lists.length, failures: v.failures, byKind: {}, dangling: [], noList: 0, unknownList: [] };

  inTx(client.db, () => {
    for (const l of v.lists) {
      client.writeCells("lists", listId.get(l.name), { name: l.name, created: l.created, body: l.body, extra: l.extra, deleted: 0 });
    }
    for (const t of v.tasks) {
      stats.byKind[t.kind] = (stats.byKind[t.kind] ?? 0) + 1;
      const extra = { ...t.extra };
      let previous = null;
      if (t.previous != null) {
        previous = taskId.get(t.previous) ?? null;
        if (previous == null) { stats.dangling.push(`${t.name} -> [[${t.previous}]]`); extra._dangling_previous = t.previous; }
      }
      let list = null;
      if (t.list != null) {
        list = listId.get(t.list) ?? null;
        if (list == null) { stats.unknownList.push(`${t.name} -> [[${t.list}]]`); extra._dangling_list = t.list; }
      } else stats.noList++;
      client.writeCells("tasks", taskId.get(t.name), {
        kind: t.kind, name: t.name, title: t.title, created: t.created, due: t.due, completed: t.completed,
        recurrence: t.recurrence, previous, reminders: t.reminders, list, order: t.order,
        alertWeight: t.alertWeight, status: t.status, series: t.series, blockedBy: t.blockedBy, after: t.after,
        body: t.body, extra, deleted: 0,
      });
    }
  });
  return { stats, taskId, listId, vault: v };
}

if (process.argv[1] === new URL(import.meta.url).pathname) {
  const [, , dbFile, root = `${process.env.HOME}/vault/main`] = process.argv;
  fs.rmSync(dbFile, { force: true }); fs.rmSync(dbFile + "-wal", { force: true }); fs.rmSync(dbFile + "-shm", { force: true });
  const c = new Client(dbFile, "import");
  const t0 = performance.now();
  const { stats } = importVault(c, root);
  const ms = performance.now() - t0;
  console.log(JSON.stringify({ ...stats, importMs: Math.round(ms), logRows: c.db.prepare("SELECT COUNT(*) n FROM log").get().n, dbBytes: fs.statSync(dbFile).size }, null, 1));
}
