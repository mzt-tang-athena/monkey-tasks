import { readListRow, readTaskRow, type Db, type RowId } from "@monkey-tasks/schemas";
import type { ListItem, TaskItem } from "@/types/task";
import { directoryOf, itemOf } from "./db-codec";

export type TaskRepository = {
  tasks(): TaskItem[];
  task(id: string): TaskItem | null;
  lists(): ListItem[];
};

export function createTaskRepository(db: Db): TaskRepository {
  const read = (id: string): TaskItem | null => {
    const row = readTaskRow(db, id as RowId);
    return row === null || row.deleted ? null : itemOf(row, directoryOf(db));
  };
  return {
    tasks() {
      const directory = directoryOf(db);
      return db
        .all<{ id: string }>("SELECT id FROM tasks WHERE deleted=0 ORDER BY id")
        .flatMap(({ id }) => {
          const row = readTaskRow(db, id as RowId);
          return row === null ? [] : (itemOf(row, directory) ?? []);
        });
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
