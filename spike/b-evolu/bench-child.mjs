import { performance } from "node:perf_hooks";
import { allLists, hr, ms, openClient, taskByName, rowToDb, dbToRow } from "./lib.mjs";

const [dir, mode, name, mnemonic] = process.argv.slice(2);
const tImports = performance.now();
const T0 = hr();
const mutate = (fn) => new Promise((resolve, reject) => fn({ onSuccess: resolve, onError: reject }));
const out = (o) => process.stdout.write(JSON.stringify(o) + "\n");

const c = await openClient({ dir, appName: "bmain", mnemonic, online: false });
await c.evolu.loadQuery(allLists, { cache: false });
const T1 = hr();

const rows = await c.evolu.loadQuery(taskByName(name), { cache: false });
const T2 = hr();
const t = rows[0];
if (!t) { out({ error: "not found " + name }); process.exit(1); }

if (mode === "check") {
  out({ due: t.due, completed: t.completed, reminders: t.reminders, hasNext: (await c.evolu.loadQuery(taskByName(name + " 2"), { cache: false })).length });
  process.exit(0);
}

const patchFor = {
  due: "2026-12-21T09:00:00",
  reminders: JSON.stringify(["2026-12-21T08:45:00"]),
};

if (mode === "tick" || mode === "press") {
  if (mode === "tick") {
    const ops = [
      mutate((o) => c.evolu.update("task", { id: t.id, completed: "2026-12-14T12:00:00" }, o)),
    ];
    if (t.recurrence) {
      const next = { ...rowToDb(dbToRow(t)), name: name + " 2", completed: null, due: patchFor.due, previous: name, previousId: t.id };
      ops.push(mutate((o) => c.evolu.insert("task", next, o)));
    }
    await Promise.all(ops);
  } else {
    await mutate((o) => c.evolu.update("task", { id: t.id, due: patchFor.due, reminders: patchFor.reminders }, o));
  }
  const Tm = hr();
  const after = await c.evolu.loadQuery(taskByName(name), { cache: false });
  const nextRows = mode === "tick" && t.recurrence ? await c.evolu.loadQuery(taskByName(name + " 2"), { cache: false }) : [];
  const T3 = hr();
  const visible = mode === "tick" ? after[0].completed != null && (!t.recurrence || nextRows.length === 1) : after[0].due === patchFor.due && after[0].reminders === patchFor.reminders;
  out({ visible, tImports, t_open: ms(T0, T1), t_read: ms(T1, T2), t_write: ms(T2, T3), t_mut: ms(T2, Tm), t_total: ms(T0, T3), rss: Math.round(process.memoryUsage().rss / 1024) });
  process.exit(0);
}

if (mode === "dur-sync") {
  c.evolu.update("task", { id: t.id, due: patchFor.due });
  process.kill(process.pid, "SIGKILL");
}
if (mode === "dur-micro") {
  c.evolu.update("task", { id: t.id, due: patchFor.due });
  await Promise.resolve();
  process.kill(process.pid, "SIGKILL");
}
if (mode === "dur-ok") {
  await mutate((o) => c.evolu.update("task", { id: t.id, due: patchFor.due }, o));
  process.kill(process.pid, "SIGKILL");
}
