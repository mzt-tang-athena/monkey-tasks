import { Clock, type Db } from "@monkey-tasks/schemas";
import { openSqlite } from "@monkey-tasks/schemas/sqlite";
import { sampleSeed } from "@/lib/vault/sample/seed";
import { todayIso } from "@/utils/dates";
import {
  loadNotes,
  noteFiles,
  wipeRows,
  writeNote,
} from "@/stores/tasks/db-notes";
import {
  createDbTaskStore,
  type DbStoreOptions,
} from "@/stores/tasks/db-store";
import type { TaskStore } from "@/stores/tasks/task-store";

export type TestTaskDb = {
  db: Db;
  clock: Clock;
  store: TaskStore;
  files(): Record<string, string>;
  read(path: string): string | null;
  write(path: string, text: string): void;
  reset(seed: Record<string, string> | string[]): void;
  idOf(name: string): string;
};

function seedFiles(seed: Record<string, string> | string[]): Record<string, string> {
  return Array.isArray(seed) ? sampleSeed(seed, todayIso()) : seed;
}

export function testTaskDb(
  seed: Record<string, string> | string[] = [],
  options: Partial<DbStoreOptions> = {},
): TestTaskDb {
  const db = openSqlite(":memory:");
  const clock = new Clock(db, "phone");
  loadNotes(db, clock, seedFiles(seed));
  const store = createDbTaskStore(async () => ({ db, clock }), {
    ringsAt: () => true,
    ...options,
  });
  return {
    db,
    clock,
    store,
    files: () => noteFiles(db),
    read: (path) => noteFiles(db)[path] ?? null,
    write: (path, text) => writeNote(db, clock, path, text),
    reset: (next) => {
      wipeRows(db);
      loadNotes(db, clock, seedFiles(next));
    },
    idOf: (name) => {
      const row = db.get<{ id: string }>(
        "SELECT id FROM tasks WHERE name=? AND deleted=0",
        name,
      );
      if (row === undefined) {
        throw new Error(`no live task named ${name}`);
      }
      return row.id;
    },
  };
}
