import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { Client } from "./client.mjs";
import { importVault } from "./import.mjs";

const OUT = process.env.OUT;
const N = Number(process.env.N ?? 30);
const VAULT = `${process.env.HOME}/vault/main`;
const here = path.dirname(new URL(import.meta.url).pathname);
const work = path.join(OUT, "bench-work");
fs.rmSync(work, { recursive: true, force: true });
fs.mkdirSync(work, { recursive: true });

const base = path.join(work, "base.db");
const c = new Client(base, "import");
importVault(c, VAULT);
c.db.exec("PRAGMA wal_checkpoint(TRUNCATE)");
c.close();
const dbBytes = fs.statSync(base).size;

for (const d of ["Tasks", "Deeds"]) fs.cpSync(path.join(VAULT, d), path.join(work, "vault", d), { recursive: true });

const q = (a, p) => { const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(p * s.length))]; };
const run = (script, args) => {
  const t0 = performance.now();
  const r = spawnSync(process.execPath, [path.join(here, script), ...args], { encoding: "utf8" });
  const wall = performance.now() - t0;
  if (r.status !== 0) throw new Error(r.stderr);
  return { ...JSON.parse(r.stdout.trim()), wall };
};
const fresh = (i) => {
  const f = path.join(work, `run-${i}.db`);
  fs.copyFileSync(base, f);
  return f;
};
const freshVault = (i) => {
  const d = path.join(work, `vault-${i}`);
  fs.cpSync(path.join(work, "vault"), d, { recursive: true });
  return d;
};

const rows = [];
const cases = [
  ["SQLite, WAL, sync NORMAL", "press", (i, op) => run("bench-child.mjs", [fresh(i), op, "NORMAL"])],
  ["SQLite, WAL, sync FULL", "press", (i, op) => run("bench-child.mjs", [fresh(i), op, "FULL"])],
  ["markdown files, node fs", "press", (i, op) => run("bench-md-child.mjs", [freshVault(i), op])],
  ["SQLite, WAL, sync NORMAL", "tick", (i, op) => run("bench-child.mjs", [fresh(i), op, "NORMAL"])],
  ["SQLite, WAL, sync FULL", "tick", (i, op) => run("bench-child.mjs", [fresh(i), op, "FULL"])],
  ["markdown files, node fs", "tick", (i, op) => run("bench-md-child.mjs", [freshVault(i), op])],
  ["SQLite, WAL, sync NORMAL", "readall", (i, op) => run("bench-child.mjs", [fresh(i), op, "NORMAL"])],
  ["markdown files, node fs", "readall", (i, op) => run("bench-md-child.mjs", [freshVault(i), op])],
];
for (const [label, op, fn] of cases) {
  const samples = [];
  for (let i = 0; i < N; i++) samples.push(fn(`${label}-${op}-${i}`.replace(/\W+/g, "_"), op));
  const col = (k) => samples.map((s) => s[k]);
  const f = (k, p) => q(col(k), p).toFixed(2);
  rows.push({ label, op, N, rows: samples[0].rows, boot: f("boot", 0.5), open: f("open", 0.5), read: f("read", 0.5), write: f("write", 0.5), writeP95: f("write", 0.95), total: f("total", 0.5), totalP95: f("total", 0.95), wall: f("wall", 0.5), wallP95: f("wall", 0.95) });
}
const head = "| operation | store | n | node boot+imports | open | read | write | total in script (p50 / p95) | spawn to exit (p50 / p95) |\n|---|---|---|---|---|---|---|---|---|";
const lines = rows.map((r) => `| ${r.op}${r.op === "readall" ? ` (${r.rows} notes)` : ""} | ${r.label} | ${r.N} | ${r.boot} | ${r.open} | ${r.read} | ${r.write} (p95 ${r.writeP95}) | ${r.total} / ${r.totalP95} | ${r.wall} / ${r.wallP95} |`);
console.log(`db bytes after import and checkpoint: ${dbBytes}\ntimes in ms, medians unless marked, node ${process.version}\n\n${head}\n${lines.join("\n")}`);
fs.rmSync(work, { recursive: true, force: true });
