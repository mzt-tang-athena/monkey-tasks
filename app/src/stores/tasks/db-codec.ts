import {
  renderNote,
  taskColumnNames,
  taskNoteValues,
  taskRowFromNote,
  type Db,
  type NoteIds,
  type NoteNames,
  type RowId,
  type TaskRow,
  type TaskRowPatch,
} from "@monkey-tasks/schemas";
import type { TaskItem } from "@/types/task";
import { taskFromText, toPublicTask } from "./task-notes";


export type Directory = {
  names: NoteNames;
  ids: NoteIds;
  taken: ReadonlySet<string>;
};

type NameRow = { id: string; name: string; deleted: number };

function lookup(rows: NameRow[]) {
  const nameOf = new Map<string, string>();
  const idOf = new Map<string, RowId>();
  const liveNames = new Set<string>();
  for (const row of rows) {
    nameOf.set(row.id, row.name);
    if (row.deleted === 0) {
      liveNames.add(row.name);
      idOf.set(row.name, row.id as RowId);
    } else if (!idOf.has(row.name)) {
      idOf.set(row.name, row.id as RowId);
    }
  }
  for (const row of rows) {
    if (row.deleted === 0) {
      idOf.set(row.name, row.id as RowId);
    }
  }
  return { nameOf, idOf, liveNames };
}

export function directoryOf(db: Db): Directory {
  const tasks = lookup(db.all<NameRow>("SELECT id, name, deleted FROM tasks"));
  const lists = lookup(db.all<NameRow>("SELECT id, name, deleted FROM lists"));
  return {
    names: {
      task: (id) => tasks.nameOf.get(id),
      list: (id) => lists.nameOf.get(id),
    },
    ids: {
      task: (name) => tasks.idOf.get(name),
      list: (name) => lists.idOf.get(name),
    },
    taken: new Set([...tasks.liveNames].map((name) => name.toLowerCase())),
  };
}

export const fileNameOf = (name: string): string => `${name}.md`;

export function textOf(row: TaskRow, directory: Directory): string {
  const { values, body } = taskNoteValues(row, directory.names);
  return renderNote(values, body);
}

export function itemOf(row: TaskRow, directory: Directory): TaskItem | null {
  const stored = taskFromText(
    {
      id: row.id,
      uri: `db:${row.id}`,
      fileName: fileNameOf(row.name),
      name: row.name,
    },
    textOf(row, directory),
  );
  return stored == null ? null : toPublicTask(stored);
}

export function rowOfText(
  id: RowId,
  name: string,
  text: string,
  directory: Directory,
): TaskRow {
  const result = taskRowFromNote(fileNameOf(name), text, id, directory.ids);
  if (!result.ok) {
    throw new Error(`the task does not read as work: ${result.errors.join("; ")}`);
  }
  return result.row;
}

const same = (a: unknown, b: unknown): boolean =>
  JSON.stringify(a) === JSON.stringify(b);

export function changedCells(before: TaskRow, after: TaskRow): TaskRowPatch {
  const cells: Record<string, unknown> = {};
  for (const column of taskColumnNames) {
    if (!same(before[column], after[column])) {
      cells[column] = after[column];
    }
  }
  return cells as TaskRowPatch;
}

export function allCells(row: TaskRow): TaskRowPatch {
  const { id: _id, ...cells } = row;
  return cells as TaskRowPatch;
}

export function editedCells(
  row: TaskRow,
  edit: (text: string) => string,
  directory: Directory,
): { cells: TaskRowPatch; after: TaskRow } {
  const before = textOf(row, directory);
  const start = rowOfText(row.id, row.name, before, directory);
  const after = rowOfText(row.id, row.name, edit(before), directory);
  return { cells: changedCells(start, after), after };
}

export function takenFiles(directory: Directory): { has(fileName: string): boolean } {
  return {
    has: (fileName) =>
      directory.taken.has(fileName.replace(/\.md$/, "").toLowerCase()),
  };
}

export function freeName(directory: Directory, base: string): string {
  let name = base;
  for (let count = 1; directory.taken.has(name.toLowerCase()); count += 1) {
    name = `${base} (${count})`;
  }
  return name;
}
