import {
  readListRow,
  readTaskRow,
  renderNote,
  taskNoteValues,
  type Db,
  type NoteNames,
  type RowId,
  type TaskRow,
} from "@mzt-tang-athena/schemas";
import { taskFromText } from "./task-notes";
import type { ListItem, TaskItem } from "@/types/task";

export const rowUri = (id: string): string => `db:${id}`;

export type TaskRepository = {
  tasks(): TaskItem[];
  task(id: string): TaskItem | null;
  lists(): ListItem[];
};

function namesOf(db: Db): NoteNames {
  const lookup = (table: "tasks" | "lists") => (id: RowId) =>
    db.get<{ name: string }>(`SELECT name FROM ${table} WHERE id=?`, id)?.name;
  return { task: lookup("tasks"), list: lookup("lists") };
}

// Render the row to note text, then parse it with the vault reader, so
// data, body and errors match a note with these fields. text is canonical.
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
