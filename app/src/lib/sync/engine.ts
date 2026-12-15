import {
  StampAheadError,
  applyPull,
  applyPushResponse,
  pendingChanges,
  pullResponse,
  pushResponse,
  type Clock,
  type Db,
} from "@monkey-tasks/schemas";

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
  timeoutMs?: number;
};

export const PUSH_BATCH = 500;
export const DEFAULT_TIMEOUT_MS = 15_000;

/** A failure with words a person can read in Settings. */
export class SyncError extends Error {}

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
    throw new SyncError(
      controller.signal.aborted
        ? "The server did not answer in time"
        : "Cannot reach the server",
      { cause: error },
    );
  } finally {
    clearTimeout(timer);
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
      // The status alone says enough.
    }
    throw new SyncError(
      reason === "stamp-ahead"
        ? "A change is stamped too far ahead. Check the phone's clock"
        : `The server answered ${response.status}`,
    );
  }
  try {
    return await response.json();
  } catch (error) {
    throw new SyncError("The server's reply was not understood", {
      cause: error,
    });
  }
}

/** Turn anything a sync run throws into the line Settings shows. */
export function describeSyncError(error: unknown): string {
  if (error instanceof SyncError) {
    return error.message;
  }
  if (error instanceof StampAheadError) {
    return "A change is stamped too far ahead. Check the phone's clock";
  }
  if (error instanceof Error && error.name === "ZodError") {
    return "The server's reply was not understood";
  }
  return error instanceof Error ? error.message : String(error);
}

/**
 * Send every unsent change, oldest first, a batch at a time. A batch
 * is marked sent only when the server has answered it.
 */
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

/** Fetch what the server holds after our cursor and merge it. */
export async function pullChanges(deps: SyncDeps): Promise<number> {
  const since = cursorOf(deps.db);
  const reply = pullResponse.parse(
    await call(
      deps,
      "GET",
      `/pull?since=${since}&node=${encodeURIComponent(deps.clock.node)}`,
    ),
  );
  applyPull(deps.db, deps.clock, reply);
  return reply.changes.length;
}
