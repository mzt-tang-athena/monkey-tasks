import { Clock, type Db } from "@mzt-tang-athena/schemas";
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

const clocks = new WeakMap<Db, Clock>();

export function clockOf(db: Db, prefix: string, now?: () => number): Clock {
  let clock = clocks.get(db);
  if (clock === undefined) {
    clock = new Clock(db, ensureNodeId(db, Math.random, prefix), { now });
    clocks.set(db, clock);
  }
  return clock;
}
