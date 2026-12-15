import { openDatabaseSync } from "expo-sqlite";
import { migrate, type Db } from "@monkey-tasks/schemas";
import { dbFromExpo, OPEN_PRAGMAS } from "./driver";

export const TASK_DB_FILE = "tasks.db";

let opened: Db | null = null;

// A screen and a headless task share one JS runtime, so they share this handle.
export function openTaskDb(): Db {
  if (opened === null) {
    const handle = openDatabaseSync(TASK_DB_FILE);
    handle.execSync(OPEN_PRAGMAS);
    const db = dbFromExpo(handle);
    migrate(db);
    opened = db;
  }
  return opened;
}
