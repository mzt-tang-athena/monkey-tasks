import {
  exportNotes,
  listColumnNames,
  noteRowId,
  planImport,
  readTaskRow,
  taskColumnNames,
  writeCells,
  type Clock,
  type Db,
  type DbValue,
  type ListRowPatch,
  type RowId,
} from "@monkey-tasks/schemas";
import { ownsPath } from "@/lib/vault/task-paths";
import { healDeedKind } from "@/lib/work-note";
import { allCells, changedCells, directoryOf, rowOfText } from "./db-codec";

const LISTS = "Tasks/Lists/";


function stemOf(path: string): string {
  const file = path.slice(path.lastIndexOf("/") + 1);
  return file.replace(/\.md$/, "");
}

function encodeCell(value: unknown): DbValue {
  if (value === null) return null;
  if (typeof value === "boolean") return value ? 1 : 0;
  if (typeof value === "string" || typeof value === "number") return value;
  if (typeof value === "object") return JSON.stringify(value);
  throw new Error(`cell value is not JSON: ${String(value)}`);
}

function insertRow(
  db: Db,
  table: "tasks" | "lists",
  row: object,
  columns: readonly string[],
): void {
  const names = ["id", ...columns];
  const values = names.map((name) =>
    encodeCell((row as Record<string, unknown>)[name]),
  );
  db.run(
    `INSERT OR IGNORE INTO ${table}(${names.join(",")}) VALUES(${names.map(() => "?").join(",")})`,
    ...values,
  );
}

export function loadNotes(db: Db, seed: Record<string, string>): void {
  const files = Object.entries(seed)
    .filter(([path]) => ownsPath(path))
    .map(([path, text]) => ({ path, text: healDeedKind(text) }));
  const plan = planImport(files);
  db.transaction(() => {
    for (const list of plan.lists) {
      insertRow(db, "lists", list, listColumnNames);
    }
    for (const task of plan.tasks) {
      insertRow(db, "tasks", task, taskColumnNames);
    }
  });
}

export function wipeRows(db: Db): void {
  db.transaction(() => {
    for (const table of ["tasks", "lists", "clock", "log"]) {
      db.run(`DELETE FROM ${table}`);
    }
  });
}

export function writeNote(
  db: Db,
  clock: Clock,
  path: string,
  text: string,
  mode: "write" | "replace" = "write",
): void {
  if (path.startsWith(LISTS)) {
    const plan = planImport([{ path, text }]);
    const list = plan.lists[0];
    if (list === undefined) {
      throw new Error(`${path} does not read as a list`);
    }
    const cells: Record<string, unknown> = {};
    for (const column of listColumnNames) {
      cells[column] = list[column];
    }
    writeCells(db, clock, "lists", list.id, { ...cells, deleted: false } as ListRowPatch);
    return;
  }
  const stem = stemOf(path);
  const directory = directoryOf(db);
  const id = directory.ids.task(stem) ?? noteRowId(path);
  const after = rowOfText(id as RowId, stem, healDeedKind(text), directory);
  const existing = readTaskRow(db, id as RowId);
  const before =
    existing === null || existing.deleted || mode === "replace"
      ? null
      : existing;
  const cells =
    before === null ? allCells(after) : { ...changedCells(before, after), deleted: false };
  if (Object.keys(cells).length > 0) {
    writeCells(db, clock, "tasks", id as RowId, cells);
  }
}

export function noteFiles(db: Db): Record<string, string> {
  return Object.fromEntries(
    exportNotes(db).notes.map((note) => [note.path, note.text]),
  );
}
