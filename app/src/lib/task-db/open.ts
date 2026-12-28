import { openDatabaseSync } from "expo-sqlite";
import { migrate, type Clock, type Db } from "@mzt-tang-athena/schemas";
import { dbFromExpo, OPEN_PRAGMAS } from "./driver";
import {
  announceCommit,
  clockOf,
  forgetClock,
  TASK_DB_FILE,
  type LandPull,
} from "./shared";

export { onTaskDbCommit, TASK_DB_FILE } from "./shared";

let opened: Db | null = null;

// A screen and a headless task share one JS runtime, so they share this handle.
export function openTaskDb(): Db {
  if (opened === null) {
    const handle = openDatabaseSync(TASK_DB_FILE);
    try {
      handle.execSync(OPEN_PRAGMAS);
      const db = dbFromExpo(handle, announceCommit, () => forgetClock(db));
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

export function prepareTaskDb(): Promise<void> {
  return Promise.resolve();
}

export function taskDbIsBusy(): boolean {
  return false;
}

export const landPull: LandPull | undefined = undefined;

export function openTaskClock(): Clock {
  return clockOf(openTaskDb(), "phone");
}
