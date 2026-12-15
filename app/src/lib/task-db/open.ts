import { openDatabaseSync } from "expo-sqlite";
import { Clock, migrate, type Db } from "@monkey-tasks/schemas";
import { dbFromExpo, OPEN_PRAGMAS } from "./driver";
import { ensureNodeId } from "./node-id";

export const TASK_DB_FILE = "tasks.db";

let opened: Db | null = null;
let clock: Clock | null = null;

const commitListeners = new Set<() => void>();

function announceCommit(): void {
  for (const listener of commitListeners) {
    try {
      listener();
    } catch {
      // A listener never changes what the write did.
    }
  }
}

/** Run `listener` after each committed write. Returns the way to stop. */
export function onTaskDbCommit(listener: () => void): () => void {
  commitListeners.add(listener);
  return () => {
    commitListeners.delete(listener);
  };
}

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
      } catch {
        // The first failure is the one to report.
      }
      throw error;
    }
  }
  return opened;
}

// The clock keeps its last stamp in memory, so a runtime holds one.
export function openTaskClock(): Clock {
  if (clock === null) {
    const db = openTaskDb();
    clock = new Clock(db, ensureNodeId(db));
  }
  return clock;
}
