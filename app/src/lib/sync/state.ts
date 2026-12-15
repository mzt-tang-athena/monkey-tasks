import type { Db } from "@monkey-tasks/schemas";

/**
 * What the last sync run left behind. It lives in the database's meta
 * table, so a screen and a headless task read the same facts.
 */
export type SyncStatus = {
  configured: boolean;
  /** Epoch milliseconds of the last run that succeeded, or null. */
  lastSync: number | null;
  /** Changes written here that the server has not taken yet. */
  unsent: number;
  /** The reason the last run failed, or null after a good run. */
  error: string | null;
  /** The earliest time a write may push again after a failure. */
  retryAt: number | null;
};

const BACKOFF_START_MS = 5_000;
const BACKOFF_CAP_MS = 120_000;

/** 5 s, then double, to a cap of two minutes. */
export function backoffMs(failures: number): number {
  return Math.min(BACKOFF_START_MS * 2 ** Math.max(0, failures - 1), BACKOFF_CAP_MS);
}

function readMeta(db: Db, key: string): string | undefined {
  return db.get<{ v: string }>("SELECT v FROM meta WHERE k=?", key)?.v;
}

function writeMeta(db: Db, key: string, value: string): void {
  db.run(
    "INSERT INTO meta(k,v) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v",
    key,
    value,
  );
}

export function unsentCount(db: Db): number {
  return db.get<{ n: number }>("SELECT COUNT(*) AS n FROM log WHERE pushed=0")?.n ?? 0;
}

export function readSyncStatus(db: Db, configured: boolean): SyncStatus {
  const ok = readMeta(db, "sync_ok");
  const error = readMeta(db, "sync_error");
  const retry = readMeta(db, "sync_retry");
  return {
    configured,
    lastSync: ok === undefined ? null : Number(ok),
    unsent: unsentCount(db),
    error: error === undefined || error === "" ? null : error,
    retryAt: retry === undefined || retry === "" ? null : Number(retry),
  };
}

// Single statements, never a transaction: a transaction would tell the
// commit listener about the sync's own bookkeeping.
export function recordSyncSuccess(db: Db, now: number): void {
  writeMeta(db, "sync_ok", String(now));
  writeMeta(db, "sync_error", "");
  writeMeta(db, "sync_failures", "0");
  writeMeta(db, "sync_retry", "");
}

/** Keep the reason, count the failure and set the next try. */
export function recordSyncFailure(db: Db, error: string, now: number): void {
  const failures = Number(readMeta(db, "sync_failures") ?? "0") + 1;
  writeMeta(db, "sync_error", error);
  writeMeta(db, "sync_failures", String(failures));
  writeMeta(db, "sync_retry", String(now + backoffMs(failures)));
}
