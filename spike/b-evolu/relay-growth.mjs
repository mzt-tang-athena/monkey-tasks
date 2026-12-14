import { rmSync, statSync, readdirSync, cpSync, mkdirSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { createOwnerSecret, createRandomBytes, ownerSecretToMnemonic } from "@evolu/common";
import { readVault } from "../common/notes.mjs";
import { EVIDENCE, VAULT, logger, openClient, relayDbBytes, rowToDb, sleep, startRelay, rssKB } from "./lib.mjs";

const log = logger("relay-growth");
const RDIR = `${EVIDENCE}/relay-growth`;
const relay = await startRelay({ dir: RDIR, fresh: true, log });
const mnemonic = ownerSecretToMnemonic(createOwnerSecret({ randomBytes: createRandomBytes() }));
const cdir = `${EVIDENCE}/growth-client`;
rmSync(cdir, { recursive: true, force: true });
const c = await openClient({ dir: cdir, appName: "growth", mnemonic, online: true });
const mutate = (fn) => new Promise((resolve, reject) => fn({ onSuccess: resolve, onError: reject }));
const settle = async () => { let last = -1, s = 0; for (let i = 0; i < 60 && s < 4; i++) { await sleep(500); const b = relayDbBytes(RDIR).total; s = b === last ? s + 1 : 0; last = b; } return last; };

const sample = readVault(VAULT).tasks.find((t) => t.name === "Change bath towel");
const rowStats = () => {
  const tmp = `${EVIDENCE}/.relay-copy`;
  rmSync(tmp, { recursive: true, force: true }); mkdirSync(tmp, { recursive: true });
  for (const f of readdirSync(`${RDIR}/data`)) cpSync(`${RDIR}/data/${f}`, `${tmp}/${f}`);
  const db = new DatabaseSync(`${tmp}/evolu-relay.db`, { readOnly: true });
  const m = db.prepare("select count(*) n, coalesce(sum(length(change)),0) b from evolu_message").get();
  const t = db.prepare("select count(*) n from evolu_timestamp").get();
  const u = db.prepare("select coalesce(sum(storedBytes),0) b from evolu_usage").get();
  db.close(); rmSync(tmp, { recursive: true, force: true });
  return { messages: m.n, changeBytes: m.b, timestampRows: t.n, usageStoredBytes: u.b };
};
const base = relayDbBytes(RDIR).total;
log(`empty relay db (one owner, nothing written): ${base} bytes`);
let id;
await mutate((o) => { id = c.evolu.insert("task", rowToDb(sample), o).id; });
const afterInsert = await settle();
log(`after 1 insert (all 20 columns in one change batch): relay ${afterInsert} bytes, +${afterInsert - base}`);

const r0 = rowStats();
log(`relay row stats after the insert: ${JSON.stringify(r0)}`);
for (let i = 0; i < 100; i++) await mutate((o) => c.evolu.update("task", { id, due: `2027-01-${String(1 + (i % 28)).padStart(2, "0")}T09:00:00` }, o));
const after100 = await settle();
log(`after 100 single-column edits (due) to one task: relay ${after100} bytes, +${after100 - afterInsert} => ${((after100 - afterInsert) / 100).toFixed(0)} bytes per edit (measured, includes SQLite page rounding and WAL)`);
const r1 = rowStats();
log(`relay row stats after 101 mutations: ${JSON.stringify(r1)}`);
log(`relay files: ${JSON.stringify(relayDbBytes(RDIR).files)}`);

for (let i = 0; i < 100; i++) await mutate((o) => c.evolu.update("task", { id, due: `2027-02-${String(1 + (i % 28)).padStart(2, "0")}T09:00:00`, reminders: JSON.stringify([`2027-02-01T08:${String(i % 60).padStart(2, "0")}:00`]), completed: i % 2 ? null : "2027-02-01T12:00:00" }, o));
const after200 = await settle();
log(`after 100 more edits of 3 columns each (due, reminders, completed): relay ${after200} bytes, +${after200 - after100} => ${((after200 - after100) / 100).toFixed(0)} bytes per edit (measured)`);
const r2 = rowStats();
log(`relay row stats after 201 mutations: ${JSON.stringify(r2)}`);
log(`exact encrypted change bytes per single-column edit: ${((r1.changeBytes - r0.changeBytes) / 100).toFixed(1)} (measured, from sum(length(change)) of the relay evolu_message table)`);
log(`exact encrypted change bytes per 3-column edit: ${((r2.changeBytes - r1.changeBytes) / 100).toFixed(1)} (measured)`);
log(`relay RSS: ${rssKB(relay.pid)} kB`);
const cf = readdirSync(cdir).map((f) => `${f}=${statSync(`${cdir}/${f}`).size}`);
log(`client db files after 201 mutations: ${cf.join(" ")}`);
const hist = await c.evolu.loadQuery((await import("./lib.mjs")).createQuery((db) => db.selectFrom("evolu_history").select("column")), { cache: false });
log(`client evolu_history rows for this one task: ${hist.length} (append-only, never compacted)`);
await relay.stop();
await log.end();
process.exit(0);
