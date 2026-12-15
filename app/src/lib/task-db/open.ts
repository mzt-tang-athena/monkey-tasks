import { openDatabaseSync } from "expo-sqlite";
import { migrate, type Db } from "@monkey-tasks/schemas";
import { dbFromExpo, OPEN_PRAGMAS } from "./driver";

/** The file sits in the app's private folder, which no other app reads. */
export const TASK_DB_FILE = "tasks.db";

let opened: Db | null = null;

/**
 * Open the task database, or return the one this process already holds.
 * A screen and a headless task share one JavaScript runtime, so they
 * share this handle. The first call sets the pragmas and creates the
 * tables, and it is safe to run on every start.
 */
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
