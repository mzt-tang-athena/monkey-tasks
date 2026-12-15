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
import { taskFromText, toPublicTask } from "./task-notes";
import type { ListItem, TaskItem } from "@/types/task";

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
  const stored = taskFromText(
    {
      id: row.id,
      uri: `db:${row.id}`,
      fileName: `${row.name}.md`,
      name: row.name,
    },
    renderNote(values, body),
  );
  return stored == null ? null : toPublicTask(stored);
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
        .map((row) => ({ id: row.id, name: row.name }))
        .sort((a, b) => a.name.localeCompare(b.name));
    },
  };
}
