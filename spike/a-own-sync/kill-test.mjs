import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { Client } from "./client.mjs";
import { importVault } from "./import.mjs";

const NAME = "Take supplements 2026-12-09";
const self = new URL(import.meta.url).pathname;

if (process.argv[2] === "child") {
  const [, , , file, point] = process.argv;
  const c = new Client(file, "kill");
  const id = c.find("tasks", "name=?", NAME)[0];
  const die = () => process.kill(process.pid, "SIGKILL");
  c.tick(id, { at: "2026-12-09T18:31:00", nextDue: "2026-12-10T18:30", hook: (p) => { if (p === point) die(); } });
  if (point === "after-commit") die();
  process.exit(0);
}

const OUT = process.env.OUT;
const work = path.join(OUT, "kill-work");
fs.rmSync(work, { recursive: true, force: true });
fs.mkdirSync(work, { recursive: true });
const base = path.join(work, "base.db");
const b = new Client(base, "import");
importVault(b, `${process.env.HOME}/vault/main`);
b.db.exec("PRAGMA wal_checkpoint(TRUNCATE)");
b.close();

const lines = ["| killed at | process signal | task completed | next rows | integrity | verdict |", "|---|---|---|---|---|---|"];
for (const point of ["after-next", "after-complete", "after-commit"]) {
  const f = path.join(work, `${point}.db`);
  fs.copyFileSync(base, f);
  const r = spawnSync(process.execPath, [self, "child", f, point]);
  const c = new Client(f, "check");
  const task = c.db.prepare("SELECT completed FROM tasks WHERE name=?").get(NAME);
  const nexts = c.db.prepare("SELECT COUNT(*) n FROM tasks WHERE previous=(SELECT id FROM tasks WHERE name=?)").get(NAME).n;
  const integrity = c.db.prepare("PRAGMA integrity_check").get().integrity_check;
  const done = task.completed != null;
  const verdict = point === "after-commit" ? (done && nexts === 1 ? "PASS both written" : "FAIL") : (!done && nexts === 0 ? "PASS neither written" : "FAIL half state");
  lines.push(`| ${point} | ${r.signal} | ${done} | ${nexts} | ${integrity} | ${verdict} |`);
  c.close();
}
console.log(lines.join("\n"));
fs.rmSync(work, { recursive: true, force: true });
