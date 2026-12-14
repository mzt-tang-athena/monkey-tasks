import { rmSync } from "node:fs";
import { EVIDENCE, RELAY_MAIN, allLists, allTasks, dbToRow, hr, ms, logger, mainMnemonic, openClient, sleep, startRelay } from "./lib.mjs";

const log = logger("athena-reader");
const relay = await startRelay({ dir: RELAY_MAIN, log });
const dir = `${EVIDENCE}/athena-reader-db`;
rmSync(dir, { recursive: true, force: true });
log("fresh headless Node process, new empty db file, same owner (mnemonic from env or tmpfs file, never written under the repo or evidence), same relay");
const t0 = hr();
const c = await openClient({ dir, appName: "areader", mnemonic: mainMnemonic(), online: true });
let tasks = [], lists = [], last = -1, stable = 0, firstRowAt = null;
for (let i = 0; i < 200 && stable < 5; i++) {
  tasks = await c.evolu.loadQuery(allTasks, { cache: false });
  lists = await c.evolu.loadQuery(allLists, { cache: false });
  if (tasks.length && firstRowAt == null) firstRowAt = ms(t0, hr());
  stable = tasks.length === last ? stable + 1 : 0;
  last = tasks.length;
  await sleep(300);
}
log(`synced into an empty db: tasks=${tasks.length} lists=${lists.length}; first rows after ${firstRowAt?.toFixed(0)} ms, stable at ${ms(t0, hr()).toFixed(0)} ms (measured, includes 1.5 s stability wait)`);
const byKind = {};
for (const r of tasks) byKind[r.kind] = (byKind[r.kind] ?? 0) + 1;
log(`by kind: ${JSON.stringify(byKind)}`);
log("agent view: open tasks with a due date, soonest first (title or name):");
const open = tasks.map(dbToRow).filter((r) => !r.completed && r.due).sort((a, b) => a.due.localeCompare(b.due)).slice(0, 8);
for (const r of open) log(`  ${r.due}  ${r.kind}  ${r.title ?? r.name}`);
const linked = tasks.filter((r) => r.previousId || r.listId).length;
log(`rows with a resolved link id (previousId or listId): ${linked}`);
await relay.stop();
await log.end();
process.exit(0);
