import {
  readListRow,
  readTaskRow,
  renderNote,
  taskNoteValues,
  type Db,
  type NoteNames,
  type RowId,
  type TaskRow,
} from "@monkey-tasks/schemas";
import { taskFromText } from "./task-notes";
import type { ListItem, TaskItem } from "@/types/task";

/** The `uri` of an item that has no file. A screen never opens it. */
export const rowUri = (id: string): string => `db:${id}`;

export type TaskRepository = {
  /** Every live task and deed, in row id order. */
  tasks(): TaskItem[];
  /** One live task or deed, or null when the id has none. */
  task(id: string): TaskItem | null;
  /** Every live list, by name. */
  lists(): ListItem[];
};

function namesOf(db: Db): NoteNames {
  const lookup = (table: "tasks" | "lists") => (id: RowId) =>
    db.get<{ name: string }>(`SELECT name FROM ${table} WHERE id=?`, id)?.name;
  return { task: lookup("tasks"), list: lookup("lists") };
}

/**
 * A row as the screens read a note. The row renders to the note text
 * the markdown copy holds, and the same parser the vault read uses
 * turns that text into the item. So `data`, `body` and `errors` match
 * what a note with these fields gives. `text` is the canonical text,
 * not a file's. The item's `id` is the row id.
 */
function itemOf(row: TaskRow, names: NoteNames): TaskItem | null {
  const { values, body } = taskNoteValues(row, names);
  return taskFromText(
    {
      id: row.id,
      uri: rowUri(row.id),
      fileName: `${row.name}.md`,
      name: row.name,
    },
    renderNote(values, body),
  );
}

export function createTaskRepository(db: Db): TaskRepository {
  const names = namesOf(db);
  const read = (id: string): TaskItem | null => {
    const row = readTaskRow(db, id as RowId);
    return row === null || row.deleted ? null : itemOf(row, names);
  };
  return {
    tasks() {
      return db
        .all<{ id: string }>("SELECT id FROM tasks WHERE deleted=0 ORDER BY id")
        .flatMap(({ id }) => read(id) ?? []);
    },
    task: read,
    lists() {
      return db
        .all<{ id: string }>("SELECT id FROM lists WHERE deleted=0")
        .flatMap(({ id }) => readListRow(db, id as RowId) ?? [])
        .map((row) => ({ name: row.name, uri: rowUri(row.id) }))
        .sort((a, b) => a.name.localeCompare(b.name));
    },
  };
}
