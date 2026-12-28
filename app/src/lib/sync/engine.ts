import {
  UnsentRejectionError,
  applyPull,
  applyPushResponse,
  pendingChanges,
  pullResponse,
  pushResponse,
  type Clock,
  type Db,
} from "@mzt-tang-athena/schemas";
import type { LandPull } from "@/lib/task-db/shared";

export type SyncConfig = { url: string; token: string };

export type FetchLike = (
  input: string,
  init: {
    method: string;
    headers: Record<string, string>;
    body?: string;
    signal: AbortSignal;
  },
) => Promise<{
  ok: boolean;
  status: number;
  json(): Promise<unknown>;
}>;

export type SyncDeps = {
  db: Db;
  clock: Clock;
  config: SyncConfig;
  fetch: FetchLike;
  landPull?: LandPull;
  timeoutMs?: number;
  signal?: AbortSignal;
};

export const PUSH_BATCH = 500;
export const PULL_PAGE = 500;
export const DEFAULT_TIMEOUT_MS = 15_000;

export const HELD_BACK_BY_THE_SERVER =
  "The server named a change this phone never sent. Your edits wait here until the tasks server on athena is fixed. Then tap Sync now";

export class SyncError extends Error {}

export class ServerUnreachable extends SyncError {}

function clean(url: string): string {
  return url.replace(/\/+$/, "");
}

async function call(
  deps: SyncDeps,
  method: "GET" | "POST",
  path: string,
  body?: unknown,
): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(
    () => controller.abort(),
    deps.timeoutMs ?? DEFAULT_TIMEOUT_MS,
  );
  const abort = () => controller.abort();
  if (deps.signal?.aborted) {
    abort();
  }
  deps.signal?.addEventListener("abort", abort, { once: true });
  const timedOut = () =>
    new ServerUnreachable("The server did not answer in time");
  try {
    let response: Awaited<ReturnType<FetchLike>>;
    try {
      response = await deps.fetch(`${clean(deps.config.url)}${path}`, {
        method,
        headers: {
          authorization: `Bearer ${deps.config.token}`,
          ...(body === undefined ? {} : { "content-type": "application/json" }),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: controller.signal,
      });
    } catch (error) {
      throw controller.signal.aborted
        ? timedOut()
        : new ServerUnreachable("Cannot reach the server", { cause: error });
    }
    if (response.status === 401) {
      throw new SyncError("The server refused the token");
    }
    if (!response.ok) {
      let reason = "";
      try {
        const payload = (await response.json()) as { error?: unknown };
        reason = typeof payload.error === "string" ? payload.error : "";
      } catch {
      }
      throw new SyncError(
        reason === "stamp-ahead"
          ? "A change is stamped too far ahead. The next sync gives it a fresh stamp"
          : `The server answered ${response.status}`,
      );
    }
    try {
      return await response.json();
    } catch (error) {
      throw controller.signal.aborted
        ? timedOut()
        : new SyncError("The server's reply was not understood", {
            cause: error,
          });
    }
  } finally {
    clearTimeout(timer);
    deps.signal?.removeEventListener("abort", abort);
  }
}

export const STORAGE_FULL =
  "This device's storage is full. Free some space, then sync again.";

export function describeSyncError(error: unknown): string {
  if (error instanceof SyncError) {
    return error.message;
  }
  if (error instanceof UnsentRejectionError) {
    return HELD_BACK_BY_THE_SERVER;
  }
  if (error instanceof Error && error.name === "ZodError") {
    return "The server's reply was not understood";
  }
  const message = error instanceof Error ? error.message : String(error);
  return message.includes("database or disk is full") ? STORAGE_FULL : message;
}

export async function pushPending(deps: SyncDeps): Promise<number> {
  const changes = pendingChanges(deps.db);
  for (let at = 0; at < changes.length; at += PUSH_BATCH) {
    const batch = changes.slice(at, at + PUSH_BATCH);
    const reply = pushResponse.parse(
      await call(deps, "POST", "/push", {
        node: deps.clock.node,
        changes: batch,
      }),
    );
    applyPushResponse(deps.db, deps.clock, reply, batch);
  }
  return changes.length;
}

function cursorOf(db: Db): number {
  const row = db.get<{ v: string }>("SELECT v FROM meta WHERE k='cursor'");
  return row === undefined ? 0 : Number(row.v);
}

export async function pullChanges(deps: SyncDeps): Promise<number> {
  let received = 0;
  for (;;) {
    const since = cursorOf(deps.db);
    const reply = pullResponse.parse(
      await call(
        deps,
        "GET",
        `/pull?since=${since}&node=${encodeURIComponent(deps.clock.node)}`,
      ),
    );
    if (deps.landPull === undefined) {
      applyPull(deps.db, deps.clock, reply);
    } else {
      await deps.landPull(reply);
    }
    received += reply.changes.length;
    if (reply.changes.length < PULL_PAGE) {
      return received;
    }
  }
}
