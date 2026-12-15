import type { Clock, Db } from "@monkey-tasks/schemas";
import {
  DEFAULT_TIMEOUT_MS,
  describeSyncError,
  pullChanges,
  pushPending,
  type FetchLike,
  type SyncConfig,
} from "./engine";
import {
  readSyncStatus,
  recordSyncFailure,
  recordSyncSuccess,
  unsentCount,
  type SyncStatus,
} from "./state";

export const DEBOUNCE_MS = 2_000;
export const HEADLESS_TIMEOUT_MS = 10_000;

export type SyncOutcome =
  | { kind: "off" }
  | { kind: "ok"; sent: number; received: number }
  | { kind: "failed"; error: string };

export type SyncServiceDeps = {
  db: Db;
  clock: Clock;
  config: () => SyncConfig | null;
  fetch: FetchLike;
  now: () => number;
  /** Run `fn` after `ms`. Returns the way to cancel it. */
  setTimer: (fn: () => void, ms: number) => () => void;
};

export type SyncService = {
  /** A write happened. Push once it has been quiet for two seconds. */
  noteWrite(): void;
  /** Push, then pull. Runs now, even inside a backoff. */
  sync(): Promise<SyncOutcome>;
  /** Push only, with a short timeout. For a headless task that ends soon. */
  pushOnce(): Promise<SyncOutcome>;
  status(): SyncStatus;
  subscribe(listener: () => void): () => void;
  stop(): void;
};

type Run = { pull: boolean; timeoutMs: number };

/**
 * The one sync loop of a JS runtime. It never blocks a write: a write
 * only arms a timer. Runs take turns. A failure keeps the reason and
 * sets a retry time in the database, and the next push waits for it.
 */
export function createSyncService(deps: SyncServiceDeps): SyncService {
  const { db } = deps;
  const listeners = new Set<() => void>();
  let cancelTimer: (() => void) | null = null;
  let tail: Promise<unknown> = Promise.resolve();
  let flight: { promise: Promise<SyncOutcome>; pull: boolean } | null = null;
  let stopped = false;

  const announce = () => {
    for (const listener of listeners) {
      listener();
    }
  };

  const retryAt = (): number => {
    const row = db.get<{ v: string }>("SELECT v FROM meta WHERE k='sync_retry'");
    return row === undefined || row.v === "" ? 0 : Number(row.v);
  };

  const arm = (delay: number) => {
    cancelTimer?.();
    if (stopped) {
      return;
    }
    const wait = Math.max(delay, retryAt() - deps.now());
    cancelTimer = deps.setTimer(() => {
      cancelTimer = null;
      void enqueue({ pull: false, timeoutMs: DEFAULT_TIMEOUT_MS });
    }, wait);
  };

  const execute = async (run: Run): Promise<SyncOutcome> => {
    const config = deps.config();
    if (config === null) {
      announce();
      return { kind: "off" };
    }
    cancelTimer?.();
    cancelTimer = null;
    const transport = {
      db,
      clock: deps.clock,
      config,
      fetch: deps.fetch,
      timeoutMs: run.timeoutMs,
    };
    let outcome: SyncOutcome;
    try {
      const sent = await pushPending(transport);
      const received = run.pull ? await pullChanges(transport) : 0;
      recordSyncSuccess(db, deps.now());
      outcome = { kind: "ok", sent, received };
    } catch (error) {
      const message = describeSyncError(error);
      try {
        recordSyncFailure(db, message, deps.now());
      } catch {
        // The outcome below still carries the reason.
      }
      outcome = { kind: "failed", error: message };
    }
    try {
      if (unsentCount(db) > 0) {
        arm(outcome.kind === "ok" ? DEBOUNCE_MS : 0);
      }
    } catch {
      // The next write or foreground arms it again.
    }
    announce();
    return outcome;
  };

  // Runs take turns. A request that a run already in the queue covers
  // shares its result: a pull run covers a push run.
  const enqueue = (run: Run): Promise<SyncOutcome> => {
    if (flight !== null && (flight.pull || !run.pull)) {
      return flight.promise;
    }
    const promise = tail.then(() => execute(run));
    const mine = { promise, pull: run.pull };
    flight = mine;
    tail = promise;
    void promise.then(() => {
      if (flight === mine) {
        flight = null;
      }
    });
    return promise;
  };

  return {
    noteWrite() {
      if (stopped || flight !== null || deps.config() === null) {
        announce();
        return;
      }
      if (unsentCount(db) > 0) {
        arm(DEBOUNCE_MS);
      }
      announce();
    },
    sync: () => enqueue({ pull: true, timeoutMs: DEFAULT_TIMEOUT_MS }),
    pushOnce: () => enqueue({ pull: false, timeoutMs: HEADLESS_TIMEOUT_MS }),
    status: () => readSyncStatus(db, deps.config() !== null),
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    stop() {
      stopped = true;
      cancelTimer?.();
      cancelTimer = null;
    },
  };
}
