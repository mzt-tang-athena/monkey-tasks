import {
  dropRejected,
  retryRejected,
  type Clock,
  type Db,
} from "@mzt-tang-athena/schemas";
import type { LandPull } from "@/lib/task-db/shared";
import {
  DEFAULT_TIMEOUT_MS,
  describeSyncError,
  pullChanges,
  pushPending,
  ServerUnreachable,
  type FetchLike,
  type SyncConfig,
  type SyncDeps,
} from "./engine";
import {
  backoffMs,
  failuresSoFar,
  readSyncStatus,
  recordSyncFailure,
  recordSyncSuccess,
  unsentCount,
  type SyncFailure,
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
  landPull?: LandPull;
  now: () => number;
  setTimer: (fn: () => void, ms: number) => () => void;
};

export type SyncService = {
  noteWrite(): void;
  sync(): Promise<SyncOutcome>;
  pushOnce(): Promise<SyncOutcome>;
  settle(id: number, way: Settlement): Promise<SyncOutcome>;
  status(): SyncStatus;
  subscribe(listener: () => void): () => void;
  stop(): void;
};

export type Settlement = "retry" | "drop";

type Run = {
  pull: boolean;
  timeoutMs: number;
  budgetMs?: number;
  first?: () => void;
};

async function pushThenPull(
  transport: SyncDeps,
  pull: boolean,
): Promise<{ sent: number; received: number }> {
  let sent: number;
  try {
    sent = await pushPending(transport);
  } catch (refusal) {
    if (pull && !(refusal instanceof ServerUnreachable)) {
      await pullChanges(transport).catch(() => 0);
    }
    throw refusal;
  }
  return { sent, received: pull ? await pullChanges(transport) : 0 };
}

export function createSyncService(deps: SyncServiceDeps): SyncService {
  const { db } = deps;
  const listeners = new Set<() => void>();
  let cancelTimer: (() => void) | null = null;
  let tail: Promise<unknown> = Promise.resolve();
  let flight: { promise: Promise<SyncOutcome>; pull: boolean } | null = null;
  let stopped = false;
  let unsavedFailure: SyncFailure | null = null;

  const announce = () => {
    for (const listener of listeners) {
      try {
        listener();
      } catch {
      }
    }
  };

  const failed = (cause: unknown): SyncOutcome => {
    const error = describeSyncError(cause);
    let failures = unsavedFailure?.failures ?? 0;
    try {
      failures = Math.max(failures, failuresSoFar(db));
    } catch {
    }
    failures++;
    const failure = { error, failures, retryAt: deps.now() + backoffMs(failures) };
    try {
      recordSyncFailure(db, failure);
      unsavedFailure = null;
    } catch {
      unsavedFailure = failure;
    }
    return { kind: "failed", error };
  };

  const retryAt = (): number => {
    if (unsavedFailure !== null) {
      return unsavedFailure.retryAt;
    }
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
    try {
      run.first?.();
    } catch (error) {
      const outcome = failed(error);
      announce();
      return outcome;
    }
    const config = deps.config();
    if (config === null) {
      announce();
      return { kind: "off" };
    }
    cancelTimer?.();
    cancelTimer = null;
    const budget = new AbortController();
    const cancelBudget =
      run.budgetMs === undefined
        ? null
        : deps.setTimer(() => budget.abort(), run.budgetMs);
    const transport: SyncDeps = {
      db,
      get clock() {
        return deps.clock;
      },
      config,
      fetch: deps.fetch,
      landPull: deps.landPull,
      timeoutMs: run.timeoutMs,
      signal: budget.signal,
    };
    let outcome: SyncOutcome;
    try {
      const { sent, received } = await pushThenPull(transport, run.pull);
      recordSyncSuccess(db, deps.now());
      unsavedFailure = null;
      outcome = { kind: "ok", sent, received };
    } catch (error) {
      outcome = failed(error);
    } finally {
      cancelBudget?.();
    }
    try {
      if (unsentCount(db) > 0) {
        arm(outcome.kind === "ok" ? DEBOUNCE_MS : 0);
      }
    } catch {
    }
    announce();
    return outcome;
  };

  const enqueue = (run: Run): Promise<SyncOutcome> => {
    if (run.first === undefined && flight !== null && (flight.pull || !run.pull)) {
      return flight.promise;
    }
    const promise = tail.then(() => execute(run));
    const mine = { promise, pull: run.pull };
    flight = mine;
    const settled = () => {
      if (flight === mine) {
        flight = null;
      }
    };
    tail = promise.then(settled, settled);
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
    pushOnce: () =>
      enqueue({
        pull: false,
        timeoutMs: HEADLESS_TIMEOUT_MS,
        budgetMs: HEADLESS_TIMEOUT_MS,
      }),
    settle: (id, way) =>
      enqueue({
        pull: true,
        timeoutMs: DEFAULT_TIMEOUT_MS,
        first: () => {
          if (way === "retry") {
            retryRejected(db, deps.clock, id);
          } else {
            dropRejected(db, id);
          }
        },
      }),
    status() {
      const saved = readSyncStatus(db, deps.config() !== null);
      return unsavedFailure === null
        ? saved
        : {
            ...saved,
            error: unsavedFailure.error,
            retryAt: unsavedFailure.retryAt,
          };
    },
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
