import { openDatabaseSync } from "expo-sqlite";
import { migrate, type Clock, type Db } from "@monkey-tasks/schemas";
import { dbFromExpo, OPEN_PRAGMAS } from "./driver";
import { announceCommit, clockOf, TASK_DB_FILE } from "./shared";

export { onTaskDbCommit, TASK_DB_FILE } from "./shared";

let opened: Db | null = null;

// A screen and a headless task share one JS runtime, so they share this handle.
export function openTaskDb(): Db {
  if (opened === null) {
    const handle = openDatabaseSync(TASK_DB_FILE);
    try {
      handle.execSync(OPEN_PRAGMAS);
      const db = dbFromExpo(handle, announceCommit);
      migrate(db);
      opened = db;
    } catch (error) {
      try {
        handle.closeSync();
      } catch {}
      throw error;
    }
  }
  return opened;
}

// The web build opens its database asynchronously first. A phone opens
// it on the first call, so there is nothing to wait for.
export function prepareTaskDb(): Promise<void> {
  return Promise.resolve();
}

export function openTaskClock(): Clock {
  return clockOf(openTaskDb(), "phone");
}
