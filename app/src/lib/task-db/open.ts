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
    } catch {}
  }
}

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
      } catch {}
      throw error;
    }
  }
  return opened;
}

export function openTaskClock(): Clock {
  if (clock === null) {
    const db = openTaskDb();
    clock = new Clock(db, ensureNodeId(db));
  }
  return clock;
}
