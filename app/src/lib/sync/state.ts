import {
  rejectedChanges,
  type Db,
  type RejectedSource,
} from "@mzt-tang-athena/schemas";

export type ParkedChange = {
  id: number;
  source: RejectedSource;
  reason: string;
  message: string;
  field: string | null;
  item: string | null;
};

export type SyncStatus = {
  configured: boolean;
  lastSync: number | null;
  unsent: number;
  error: string | null;
  retryAt: number | null;
  parked: ParkedChange[];
};

const BACKOFF_START_MS = 5_000;
const BACKOFF_CAP_MS = 120_000;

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

function textOf(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

function itemName(db: Db, table: string | null, row: string | null): string | null {
  if (row === null) {
    return null;
  }
  if (table === "tasks") {
    const task = db.get<{ title: string | null; name: string | null }>(
      "SELECT title, name FROM tasks WHERE id=?",
      row,
    );
    return task?.title ?? task?.name ?? null;
  }
  if (table === "lists") {
    return db.get<{ name: string | null }>("SELECT name FROM lists WHERE id=?", row)?.name ?? null;
  }
  return null;
}

export function parkedChanges(db: Db): ParkedChange[] {
  return rejectedChanges(db).map((entry) => {
    const cell =
      typeof entry.change === "object" && entry.change !== null
        ? (entry.change as Record<string, unknown>)
        : {};
    return {
      id: entry.id,
      source: entry.source,
      reason: entry.reason,
      message: entry.message,
      field: textOf(cell.column),
      item: itemName(db, textOf(cell.table), textOf(cell.row)),
    };
  });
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
    parked: parkedChanges(db),
  };
}

export function recordSyncSuccess(db: Db, now: number): void {
  writeMeta(db, "sync_ok", String(now));
  writeMeta(db, "sync_error", "");
  writeMeta(db, "sync_failures", "0");
  writeMeta(db, "sync_retry", "");
}

export type SyncFailure = { error: string; failures: number; retryAt: number };

export function failuresSoFar(db: Db): number {
  return Number(readMeta(db, "sync_failures") ?? "0");
}

export function recordSyncFailure(db: Db, failure: SyncFailure): void {
  writeMeta(db, "sync_error", failure.error);
  writeMeta(db, "sync_failures", String(failure.failures));
  writeMeta(db, "sync_retry", String(failure.retryAt));
}
