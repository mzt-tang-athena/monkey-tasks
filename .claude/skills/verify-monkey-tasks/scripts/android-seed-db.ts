/**
 * Writes a task database seeded from a folder of vault notes, for the
 * emulator's app. The db app reads rows, not notes, so android-launch
 * and the reminder and alarm checks seed it through this file.
 *
 * Usage: tsx android-seed-db.ts <out tasks.db> <notes dir>
 */
import { mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { migrate, Clock } from "@monkey-tasks/schemas";
import { openSqlite } from "../../../../app/src/testing/sqlite";
import { loadNotes } from "../../../../app/src/stores/tasks/db-notes";

const [out, notesDir] = process.argv.slice(2);
if (out == null || notesDir == null) {
  console.error("usage: tsx android-seed-db.ts <out tasks.db> <notes dir>");
  process.exit(2);
}

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    return statSync(full).isDirectory() ? walk(full) : [full];
  });
}

const files: Record<string, string> = {};
for (const full of walk(notesDir)) {
  if (!full.endsWith(".md")) continue;
  const path = relative(notesDir, full).split("\\").join("/");
  files[path] = readFileSync(full, "utf8");
}

rmSync(out, { force: true });
rmSync(`${out}-wal`, { force: true });
rmSync(`${out}-shm`, { force: true });
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, "");
const db = openSqlite(out);
migrate(db);
new Clock(db, "phone");
loadNotes(db, files);
const tasks = db.get<{ n: number }>("SELECT count(*) AS n FROM tasks")?.n ?? 0;
const lists = db.get<{ n: number }>("SELECT count(*) AS n FROM lists")?.n ?? 0;
db.close();
console.log(`seeded ${tasks} tasks and ${lists} lists from ${Object.keys(files).length} notes into ${out}`);
