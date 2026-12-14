import { rmSync, statSync, readdirSync } from "node:fs";
import { readVault } from "../common/notes.mjs";
import {
  EVIDENCE, MAIN_DIR, RELAY_MAIN, VAULT, allLists, allTasks, hr, ms, logger, mainMnemonic, openClient, relayDbBytes,
  rowToDb, sleep, startRelay, rssKB,
} from "./lib.mjs";

const log = logger("import");
const mnemonic = mainMnemonic({ create: true });
const relay = await startRelay({ dir: RELAY_MAIN, fresh: true, log });
rmSync(`${EVIDENCE}/db`, { recursive: true, force: true });

const vault = readVault(VAULT);
log(`vault read (read only): files=${vault.files} tasks=${vault.tasks.length} lists=${vault.lists.length} parse failures=${vault.failures.length} skipped=${vault.skipped}`);
for (const f of vault.failures) log(`  FAIL ${f.file}: ${f.errors.join("; ")}`);

const names = new Map();
for (const t of vault.tasks) names.set(t.name, (names.get(t.name) ?? 0) + 1);
const dup = [...names].filter(([, n]) => n > 1);
log(`duplicate task names across Tasks/ and Deeds/: ${dup.length}${dup.length ? " " + JSON.stringify(dup) : ""}`);

const c = await openClient({ dir: MAIN_DIR, appName: "bmain", mnemonic, online: true });
const ev = c.evolu;
const mutate = (fn) => new Promise((resolve, reject) => fn({ onSuccess: resolve, onError: reject }));

const t0 = hr();
const listIds = new Map();
for (const l of vault.lists) {
  await mutate((o) => { listIds.set(l.name, ev.insert("list", { name: l.name, created: l.created, body: l.body, extra: JSON.stringify(l.extra ?? {}) }, o).id); });
}
const taskIds = new Map();
for (const t of vault.tasks) {
  await mutate((o) => { taskIds.set(t.name, ev.insert("task", rowToDb(t), o).id); });
}
const t1 = hr();
log(`inserted ${listIds.size} lists and ${taskIds.size} tasks, awaited each one: ${ms(t0, t1).toFixed(0)} ms (measured)`);

let unresolvedPrev = 0, resolvedPrev = 0, unresolvedList = 0, resolvedList = 0;
const unresolved = [];
for (const t of vault.tasks) {
  const patch = {};
  if (t.previous != null) {
    if (taskIds.has(t.previous)) { patch.previousId = taskIds.get(t.previous); resolvedPrev++; } else { unresolvedPrev++; unresolved.push(`previous "${t.previous}" of "${t.name}"`); }
  }
  if (t.list != null) {
    if (listIds.has(t.list)) { patch.listId = listIds.get(t.list); resolvedList++; } else { unresolvedList++; unresolved.push(`list "${t.list}" of "${t.name}"`); }
  }
  if (Object.keys(patch).length) await mutate((o) => ev.update("task", { id: taskIds.get(t.name), ...patch }, o));
}
log(`links: previous resolved=${resolvedPrev} unresolved=${unresolvedPrev}; list resolved=${resolvedList} unresolved=${unresolvedList}`);
for (const u of unresolved) log(`  unresolved: ${u}`);

const tasks = await ev.loadQuery(allTasks, { cache: false });
const lists = await ev.loadQuery(allLists, { cache: false });
log(`re-query from local db: tasks=${tasks.length} lists=${lists.length}`);
const byKind = {};
for (const r of tasks) byKind[r.kind] = (byKind[r.kind] ?? 0) + 1;
log(`tasks by kind: ${JSON.stringify(byKind)}`);

log("waiting for upload to the relay (poll relay db size until stable)...");
let last = -1, stable = 0;
for (let i = 0; i < 60 && stable < 4; i++) {
  await sleep(500);
  const b = relayDbBytes(RELAY_MAIN).total;
  stable = b === last ? stable + 1 : 0;
  last = b;
}
const sizes = relayDbBytes(RELAY_MAIN);
log(`relay db after import: ${JSON.stringify(sizes)} (measured)`);
log(`relay RSS after import: ${rssKB(relay.pid)} kB (measured)`);
const clientFiles = readdirSync(MAIN_DIR).map((f) => `${f}=${statSync(`${MAIN_DIR}/${f}`).size}`);
log(`client db files: ${clientFiles.join(" ")} (measured)`);
await relay.stop();
await log.end();
process.exit(0);
