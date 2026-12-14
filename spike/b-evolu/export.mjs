import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { parseNote, parseList, readVault, renderList, renderTask } from "../common/notes.mjs";
import { EVIDENCE, MAIN_DIR, VAULT, allLists, allTasks, dbToRow, logger, mainMnemonic, openClient } from "./lib.mjs";

const log = logger("export");
const OUT = `${EVIDENCE}/export`;
rmSync(OUT, { recursive: true, force: true });

const vault = readVault(VAULT);
const origByName = new Map(vault.tasks.map((t) => [t.name, t]));
const origListByName = new Map(vault.lists.map((l) => [l.name, l]));

const c = await openClient({ dir: MAIN_DIR, appName: "bmain", mnemonic: mainMnemonic(), online: false });
const tasks = await c.evolu.loadQuery(allTasks, { cache: false });
const lists = await c.evolu.loadQuery(allLists, { cache: false });
log(`db rows: tasks=${tasks.length} lists=${lists.length}`);

const dirOf = { tasks: "Tasks", deeds: "Deeds", quests: "Deeds", series: "Deeds" };
let exact = 0, bytesSame = 0, orderOnly = 0, otherText = 0;
const otherExamples = [];
const diffs = [];
for (const d of tasks) {
  const row = dbToRow(d);
  const orig = origByName.get(row.name);
  const { file, ...origRow } = orig;
  const text = renderTask(row);
  const path = `${OUT}/${file}`;
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
  const parsed = parseNote(`${row.name}.md`, text);
  if (!parsed.ok) { diffs.push({ name: row.name, why: "re-parse failed: " + parsed.errors.join("; ") }); continue; }
  const bad = Object.keys(origRow).filter((k) => !isDeepStrictEqual(parsed.row[k], origRow[k]));
  const dbBad = Object.keys(origRow).filter((k) => !isDeepStrictEqual(row[k], origRow[k]));
  if (bad.length === 0 && dbBad.length === 0) exact++;
  else diffs.push({ name: row.name, rereadDiffers: bad, dbDiffers: dbBad, was: bad.map((k) => [JSON.stringify(origRow[k]), JSON.stringify(parsed.row[k])]) });
  const origText = readFileSync(`${VAULT}/${file}`, "utf8");
  if (origText === text) bytesSame++;
  else if ([...origText.split("\n")].sort().join("\n") === [...text.split("\n")].sort().join("\n")) orderOnly++;
  else { otherText++; if (otherExamples.length < 3) otherExamples.push({ name: row.name, orig: origText.slice(0, 500), out: text.slice(0, 500) }); }
  if (false) {
    globalThis.__firstTextDiff = { name: row.name, orig: origText.slice(0, 700), out: text.slice(0, 700) };
  }
}
log(`tasks: ${exact}/${tasks.length} round-trip exactly field by field (db row == original parse AND re-parse of exported text == original parse)`);
log(`tasks: ${bytesSame}/${tasks.length} exported files are byte-identical to the vault file; ${orderOnly} differ only in the order of lines (same set of lines); ${otherText} differ in the text itself`);
for (const e of otherExamples) log("  text diff example: " + JSON.stringify(e));
for (const d of diffs) log(`  DIFF ${JSON.stringify(d)}`);
if (globalThis.__firstTextDiff && bytesSame < tasks.length) {
  log("first byte difference (orig vs out), truncated:");
  log(JSON.stringify(globalThis.__firstTextDiff));
}

let listExact = 0, listBytes = 0;
for (const l of lists) {
  const orig = origListByName.get(l.name);
  const text = renderList({ created: l.created, body: l.body });
  const path = `${OUT}/${orig.file}`;
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
  const re = parseList(`${l.name}.md`, text);
  if (re.created === orig.created && re.body === orig.body && isDeepStrictEqual(re.extra, orig.extra)) listExact++;
  if (readFileSync(`${VAULT}/${orig.file}`, "utf8") === text) listBytes++;
}
log(`lists: ${listExact}/${lists.length} round-trip exactly, ${listBytes}/${lists.length} byte-identical`);
log(`export written under ${OUT} (never under the vault)`);
await log.end();
process.exit(0);
