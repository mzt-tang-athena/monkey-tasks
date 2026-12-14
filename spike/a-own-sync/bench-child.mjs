import { Client } from "./client.mjs";
import { rowOf } from "./core.mjs";

const boot = performance.now();
const [, , file, op, sync = "NORMAL"] = process.argv;
const NAME = "Take supplements 2026-12-09";
let t = performance.now();
const c = new Client(file, "bench", { sync });
const open = performance.now() - t;
let read = 0, write = 0, rows = 0;

if (op === "readall") {
  t = performance.now();
  const ids = c.db.prepare("SELECT id FROM tasks WHERE deleted=0").all();
  rows = ids.map((r) => rowOf(c.db, "tasks", r.id)).length;
  read = performance.now() - t;
} else {
  t = performance.now();
  const id = c.find("tasks", "name=?", NAME)[0];
  const task = rowOf(c.db, "tasks", id);
  read = performance.now() - t;
  t = performance.now();
  if (op === "tick") c.tick(id, { at: "2026-12-09T18:31:00", nextDue: "2026-12-10T18:30" });
  else if (op === "press") c.set("tasks", id, { due: "2026-12-09T19:30", reminders: ["2026-12-09T19:30"] });
  else throw new Error(op);
  write = performance.now() - t;
  if (!task) throw new Error("task missing");
}
const total = performance.now() - boot;
c.close();
console.log(JSON.stringify({ boot, open, read, write, total, rows }));
