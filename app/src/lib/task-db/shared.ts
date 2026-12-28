import { Clock, type Db, type PullResponse } from "@mzt-tang-athena/schemas";
import { newNodeId } from "./node-id";

export const TASK_DB_FILE = "tasks.db";

export type LandPull = (reply: PullResponse) => Promise<void>;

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
const nodes = new WeakMap<Db, string>();

export function forgetClock(db: Db): void {
  clocks.delete(db);
}

export function clockOf(db: Db, prefix: string, now?: () => number): Clock {
  let clock = clocks.get(db);
  if (clock === undefined) {
    clock = new Clock(db, nodes.get(db) ?? newNodeId(prefix), { now });
    clocks.set(db, clock);
    nodes.set(db, clock.node);
  }
  return clock;
}
