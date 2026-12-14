import fs from "node:fs";
import { Client } from "./client.mjs";
import { importVault } from "./import.mjs";
const f = process.env.OUT + "/warm.db";
for (const s of ["", "-wal", "-shm"]) fs.rmSync(f + s, { force: true });
const seed = new Client(f, "seed"); importVault(seed, `${process.env.HOME}/vault/main`); seed.db.exec("PRAGMA wal_checkpoint(TRUNCATE)"); seed.close();
const c = new Client(f, "w");
const ids = c.db.prepare("SELECT id FROM tasks LIMIT 8").all().map((r) => r.id);
const out = [];
for (const [i, id] of ids.entries()) {
  const t = performance.now();
  c.set("tasks", id, { due: `2026-12-2${i}`, reminders: [`2026-12-2${i}T09:00`] });
  out.push(+(performance.now() - t).toFixed(2));
}
console.log("press-shaped write, same process, successive ms:", out.join(", "));
