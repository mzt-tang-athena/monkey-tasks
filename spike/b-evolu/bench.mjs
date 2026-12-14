import { cpSync, rmSync, mkdirSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { readVault } from "../common/notes.mjs";
import { EVIDENCE, HERE, MAIN_DIR, VAULT, logger, mainMnemonic, median, pct } from "./lib.mjs";

const log = logger("bench");
const mnemonic = mainMnemonic();
const vault = readVault(VAULT);
const recurring = vault.tasks.filter((t) => t.recurrence && !t.completed).map((t) => t.name);
const plain = vault.tasks.filter((t) => !t.recurrence && !t.completed).map((t) => t.name);
const any = vault.tasks.map((t) => t.name);
const N = 30;
const SCRATCH = `${EVIDENCE}/bench-runs`;

function child(dirName, mode, name) {
  const dir = `${SCRATCH}/${dirName}`;
  const t = process.hrtime.bigint();
  const r = spawnSync(process.execPath, [`${HERE}bench-child.mjs`, dir, mode, name, mnemonic], { encoding: "utf8", env: { PATH: process.env.PATH, HOME: process.env.HOME } });
  const wall = Number(process.hrtime.bigint() - t) / 1e6;
  return { r, wall, dir };
}
const fresh = (dirName) => { rmSync(`${SCRATCH}/${dirName}`, { recursive: true, force: true }); mkdirSync(SCRATCH, { recursive: true }); cpSync(MAIN_DIR, `${SCRATCH}/${dirName}`, { recursive: true }); };

function series(label, mode, names) {
  const runs = [];
  for (let i = 0; i < N; i++) {
    fresh("run");
    const { r, wall } = child("run", mode, names[i % names.length]);
    const line = r.stdout.trim().split("\n").pop();
    let j; try { j = JSON.parse(line); } catch { log(`  run ${i} bad output: ${r.stdout} ${r.stderr.slice(0, 300)}`); continue; }
    if (j.error || j.visible === false) { log(`  run ${i} problem: ${JSON.stringify(j)}`); continue; }
    runs.push({ ...j, wall });
  }
  log(`${label}: ${runs.length}/${N} runs ok (mode=${mode}, tasks cycled over ${names.length}). Times in ms, measured.`);
  for (const k of ["tImports", "t_open", "t_read", "t_mut", "t_write", "t_total", "wall"]) {
    const a = runs.map((x) => x[k]);
    log(`  ${k.padEnd(8)} median ${median(a).toFixed(1)}  p95 ${pct(a, 95).toFixed(1)}  min ${Math.min(...a).toFixed(1)}  max ${Math.max(...a).toFixed(1)}`);
  }
  log(`  child RSS at end: median ${median(runs.map((x) => x.rss)) } kB`);
  return runs;
}

log("Node on this PC, warm file cache, offline (no transport), db copied fresh per run, 107 imported rows. tImports = module load before the clock starts; t_open = create Evolu + first query; t_mut = mutation call until onSuccess (stored and subscribed queries updated); t_write = t_mut + re-query that proves it is visible; wall = whole child process as seen by the parent.");
series("tick on a recurring task (complete + insert next occurrence)", "tick", recurring);
series("tick on a non-recurring task (complete only)", "tick", plain);
series("press Later (set due + reminders)", "press", any);

log("\ndurability: is a write on disk when the mutation call returns?");
const T = 10;
for (const [mode, label] of [["dur-sync", "SIGKILL right after update() returns"], ["dur-micro", "SIGKILL one microtask after update() returns"], ["dur-ok", "SIGKILL after onSuccess"]]) {
  let kept = 0;
  for (let i = 0; i < T; i++) {
    fresh("dur");
    const name = any[i % any.length];
    const before = child("dur", "check", name);
    const b = JSON.parse(before.r.stdout.trim().split("\n").pop());
    const k = child("dur", mode, name);
    const after = child("dur", "check", name);
    const a = JSON.parse(after.r.stdout.trim().split("\n").pop());
    if (a.due === "2026-12-21T09:00:00" && b.due !== a.due) kept++;
  }
  log(`  ${label}: change survived in ${kept}/${T} trials (measured)`);
}
rmSync(SCRATCH, { recursive: true, force: true });
await log.end();
