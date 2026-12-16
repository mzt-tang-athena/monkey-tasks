import { Clock, type Db } from "@monkey-tasks/schemas";
import { ensureNodeId } from "./node-id";

export const TASK_DB_FILE = "tasks.db";

const commitListeners = new Set<() => void>();

export function announceCommit(): void {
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

const pullListeners = new Set<() => void>();

export function announcePull(): void {
  for (const listener of pullListeners) {
    try {
      listener();
    } catch {}
  }
}

export function onTaskDbPull(listener: () => void): () => void {
  pullListeners.add(listener);
  return () => {
    pullListeners.delete(listener);
  };
}

const clocks = new WeakMap<Db, Clock>();

export function clockOf(db: Db, prefix: string): Clock {
  let clock = clocks.get(db);
  if (clock === undefined) {
    clock = new Clock(db, ensureNodeId(db, Math.random, prefix));
    clocks.set(db, clock);
  }
  return clock;
}
