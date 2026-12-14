import fs from "node:fs";
import path from "node:path";
import { Client } from "./client.mjs";
import { importVault } from "./import.mjs";
import { rowOf } from "./core.mjs";
import { parseNote, renderTask, renderList, readVault } from "../common/notes.mjs";

/** The read-only Obsidian copy: every live row back to a markdown note. */
export function exportMarkdown(db, outRoot) {
  const taskIds = db.prepare("SELECT id FROM tasks WHERE deleted=0").all().map((r) => r.id);
  const listIds = db.prepare("SELECT id FROM lists WHERE deleted=0").all().map((r) => r.id);
  const nameOf = (tbl, id) => (id == null ? null : db.prepare(`SELECT name FROM ${tbl} WHERE id=?`).get(id)?.name ?? null);
  const written = [];
  for (const id of listIds) {
    const l = rowOf(db, "lists", id);
    const rel = path.join("Tasks", "Lists", `${l.name}.md`);
    fs.mkdirSync(path.dirname(path.join(outRoot, rel)), { recursive: true });
    fs.writeFileSync(path.join(outRoot, rel), renderList(l));
    written.push(rel);
  }
  for (const id of taskIds) {
    const t = rowOf(db, "tasks", id);
    const extra = { ...t.extra };
    const previous = nameOf("tasks", t.previous) ?? extra._dangling_previous ?? null;
    const list = nameOf("lists", t.list) ?? extra._dangling_list ?? null;
    delete extra._dangling_previous; delete extra._dangling_list;
    const rel = path.join(t.kind === "deeds" ? "Deeds" : "Tasks", `${t.name}.md`);
    fs.mkdirSync(path.dirname(path.join(outRoot, rel)), { recursive: true });
    fs.writeFileSync(path.join(outRoot, rel), renderTask({ ...t, previous, list, extra }));
    written.push(rel);
  }
  return written;
}

const norm = (r) => JSON.stringify(Object.fromEntries(Object.entries(r).filter(([k]) => k !== "file" && k !== "body").sort(([a], [b]) => a.localeCompare(b))));

if (process.argv[1] === new URL(import.meta.url).pathname) {
  const out = process.env.OUT;
  const root = `${process.env.HOME}/vault/main`;
  const dbFile = path.join(out, "export.db");
  for (const s of ["", "-wal", "-shm"]) fs.rmSync(dbFile + s, { force: true });
  const c = new Client(dbFile, "export");
  importVault(c, root);
  const dir = path.join(out, "export");
  fs.rmSync(dir, { recursive: true, force: true });
  const t0 = performance.now();
  const written = exportMarkdown(c.db, dir);
  const ms = performance.now() - t0;

  const original = readVault(root);
  const back = readVault(dir);
  const byName = new Map(back.tasks.map((t) => [t.name, t]));
  let fieldExact = 0, bodyExact = 0, byteExact = 0;
  const diffs = [];
  for (const o of original.tasks) {
    const b = byName.get(o.name);
    if (!b) { diffs.push(`${o.name}: missing`); continue; }
    if (norm(o) === norm(b)) fieldExact++; else diffs.push(`${o.name}: fields differ\n   was ${norm(o)}\n   now ${norm(b)}`);
    if (o.body === b.body) bodyExact++; else diffs.push(`${o.name}: body differs`);
    if (fs.readFileSync(path.join(root, o.file), "utf8") === fs.readFileSync(path.join(dir, o.file), "utf8")) byteExact++;
  }
  const listOk = original.lists.every((l) => back.lists.some((b) => b.name === l.name && b.created === l.created));
  console.log(JSON.stringify({ notesWritten: written.length, exportMs: Math.round(ms), tasksCompared: original.tasks.length, fieldsRoundTrip: fieldExact, bodiesRoundTrip: bodyExact, bytesIdentical: byteExact, listsRoundTrip: listOk }, null, 1));
  console.log(diffs.slice(0, 8).join("\n"));
}
