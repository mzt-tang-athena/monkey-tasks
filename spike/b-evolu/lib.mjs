import { installPolyfills } from "@evolu/common/polyfills";
installPolyfills();
import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import {
  AppName, createAppOwner, createConsole, createOwnerSecret, createRandomBytes, ownerSecretToMnemonic, createEvolu, createOwnerWebSocketTransport,
  createQueryBuilder, FiniteNumber, id, Mnemonic, mnemonicToOwnerSecret, nullOr,
  String as Str, RelayUrl,
} from "@evolu/common";
import { createEvoluDeps as createCommonDeps } from "@evolu/common/local-first";
import { createNodeJsSqliteDriver } from "@evolu/nodejs";
import { createEvoluDeps as createSharedDeps } from "./vendor/shared.js";
import { createRun } from "./vendor/Task.js";

export const EVIDENCE = "/home/monkey/code/monkey-tasks/worktrees/evidence-tasks-in-sqlite/b-evolu";
export const RELAY_PORT = Number(process.env.SPIKE_RELAY_PORT ?? 47311);
export const RELAY_URL = `ws://127.0.0.1:${RELAY_PORT}/`;
export const MNEMONIC_FILE = `${EVIDENCE}/.owner-mnemonic`;

export const TaskId = id("Task");
export const ListId = id("List");
const S = nullOr(Str);

export const Schema = {
  task: {
    id: TaskId,
    kind: Str,
    name: Str,
    title: S,
    created: Str,
    due: S,
    completed: S,
    recurrence: S,
    previous: S,
    previousId: S,
    reminders: Str,
    list: S,
    listId: S,
    order: nullOr(FiniteNumber),
    alertWeight: S,
    status: S,
    series: S,
    blockedBy: Str,
    after: Str,
    body: Str,
    extra: Str,
  },
  list: {
    id: ListId,
    name: Str,
    created: S,
    body: S,
    extra: Str,
  },
};

export const createQuery = createQueryBuilder(Schema);

export const allTasks = createQuery((db) => db.selectFrom("task").selectAll().where("isDeleted", "is not", 1).orderBy("name"));
export const allTasksIncludingDeleted = createQuery((db) => db.selectFrom("task").selectAll().orderBy("name"));
export const allLists = createQuery((db) => db.selectFrom("list").selectAll().where("isDeleted", "is not", 1).orderBy("name"));
export const taskByName = (name) => createQuery((db) => db.selectFrom("task").selectAll().where("name", "=", name).where("isDeleted", "is not", 1));

export function rowToDb(r) {
  return {
    kind: r.kind, name: r.name, title: r.title, created: r.created, due: r.due, completed: r.completed,
    recurrence: r.recurrence, previous: r.previous, previousId: null, reminders: JSON.stringify(r.reminders ?? []),
    list: r.list, listId: null, order: r.order, alertWeight: r.alertWeight, status: r.status, series: r.series,
    blockedBy: JSON.stringify(r.blockedBy ?? []), after: JSON.stringify(r.after ?? []), body: r.body ?? "",
    extra: JSON.stringify(r.extra ?? {}),
  };
}

export function dbToRow(d) {
  return {
    kind: d.kind, name: d.name, title: d.title, created: d.created, due: d.due, completed: d.completed,
    recurrence: d.recurrence, previous: d.previous, reminders: JSON.parse(d.reminders), list: d.list,
    order: d.order, alertWeight: d.alertWeight, status: d.status, series: d.series,
    blockedBy: JSON.parse(d.blockedBy), after: JSON.parse(d.after), body: d.body, extra: JSON.parse(d.extra),
  };
}

export const ownerFromMnemonic = (mnemonicText) => createAppOwner(mnemonicToOwnerSecret(Mnemonic.orThrow(mnemonicText)));

const noop = () => {};

export async function openClient({ dir, appName, mnemonic, online, quiet = true }) {
  mkdirSync(dir, { recursive: true });
  process.chdir(dir);
  const console = createConsole({ level: quiet ? "error" : "log" });
  const sqliteDeps = {
    createSqliteDriver: createNodeJsSqliteDriver,
    deleteDatabaseFiles: () => async () => ({ ok: true, value: undefined }),
    reloadApp: noop,
    console,
  };
  const deps = createSharedDeps(sqliteDeps);
  const run = createRun(deps);
  const appOwner = ownerFromMnemonic(mnemonic);
  const transports = online
    ? [createOwnerWebSocketTransport({ url: RelayUrl.orThrow(RELAY_URL), ownerId: appOwner.id })]
    : [];
  const evolu = await run.orThrow(
    createEvolu(Schema, { appName: AppName.orThrow(appName), appOwner, transports }),
  );
  return { run, deps, evolu, appOwner, dir, appName };
}

export const hr = () => process.hrtime.bigint();
export const ms = (a, b) => Number(b - a) / 1e6;
export const pct = (arr, p) => { const s = [...arr].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.ceil((p / 100) * s.length) - 1)]; };
export const median = (arr) => pct(arr, 50);

import { spawn } from "node:child_process";
import { createWriteStream, openSync, existsSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

export const HERE = fileURLToPath(new URL(".", import.meta.url));
export const RELAY_DIR = `${EVIDENCE}/relay`;
export const RELAY_MAIN = `${EVIDENCE}/relay-main`;
export const MAIN_DIR = `${EVIDENCE}/db/main`;
export const VAULT = "/home/monkey/vault/main";

export function mainMnemonic({ create = false } = {}) {
  if (process.env.SPIKE_MNEMONIC) return process.env.SPIKE_MNEMONIC;
  const f = `${process.env.XDG_RUNTIME_DIR ?? "/tmp"}/spike-b-evolu.mnemonic`;
  if (create || !existsSync(f)) {
    if (!create) throw new Error("no mnemonic: run import.mjs first");
    writeFileSync(f, ownerSecretToMnemonic(createOwnerSecret({ randomBytes: createRandomBytes() })), { mode: 0o600 });
  }
  return readFileSync(f, "utf8").trim();
}

export function logger(name) {
  mkdirSync(EVIDENCE, { recursive: true });
  const stream = createWriteStream(`${EVIDENCE}/${name}.txt`, { flags: "w" });
  const log = (...a) => {
    const line = a.map((x) => (typeof x === "string" ? x : JSON.stringify(x))).join(" ");
    console.log(line);
    stream.write(line + "\n");
  };
  log.end = () => new Promise((r) => stream.end(r));
  return log;
}

export const sleep = (n) => new Promise((r) => setTimeout(r, n));

export function rssKB(pid) {
  try {
    const m = /VmRSS:\s+(\d+) kB/.exec(readFileSync(`/proc/${pid}/status`, "utf8"));
    return m ? Number(m[1]) : null;
  } catch { return null; }
}

export function relayDbBytes(dir = RELAY_DIR) {
  const d = `${dir}/data`;
  if (!existsSync(d)) return { total: 0, files: {} };
  const files = {};
  let total = 0;
  for (const f of readdirSync(d)) { const s = statSync(`${d}/${f}`).size; files[f] = s; total += s; }
  return { total, files };
}

export async function startRelay({ dir = RELAY_DIR, fresh = false, log = () => {} } = {}) {
  if (fresh) rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const bin = `${HERE}node_modules/@evolu/relay/dist/src/index.js`;
  const out = openSync(`${dir}/relay.log`, "a");
  const child = spawn(process.execPath, [bin], {
    cwd: dir,
    env: { PATH: process.env.PATH, HOME: process.env.HOME, PORT: String(RELAY_PORT) },
    stdio: ["ignore", out, out],
  });
  writeFileSync(`${dir}/relay.pid`, String(child.pid));
  for (let i = 0; i < 100; i++) {
    try { const r = await fetch(`http://127.0.0.1:${RELAY_PORT}/health`); if (r.ok) break; } catch {}
    await sleep(100);
  }
  log(`relay up pid=${child.pid} port=${RELAY_PORT}`);
  return {
    pid: child.pid,
    stop: async () => {
      child.kill("SIGTERM");
      await new Promise((r) => (child.exitCode !== null ? r() : child.once("exit", r)));
      log(`relay stopped pid=${child.pid}`);
    },
  };
}
