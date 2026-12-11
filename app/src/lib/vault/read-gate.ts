import { hashKey, type QueryClient, type QueryKey } from "@tanstack/react-query";
import { recordBreadcrumb } from "@/lib/breadcrumbs";
import { laneBusy, onLaneEvent } from "./lane";

/**
 * How vault reads and vault writes take turns (ADR 0017, ADR 0037,
 * ADR 20261210-how-the-app-writes-the-vault).
 *
 * A read never lands over a write. A read that starts while a write is
 * pending waits for the vault queue and the lane to drain. A write that
 * starts while a read runs cancels the read and marks it deferred, and
 * the last write to settle runs it again. No other read follows a
 * write.
 */

/** The first part of every vault mutation key, and their one scope. */
export const VAULT_SCOPE = "vault";

/** The reads a write cancelled, per client, by query hash. */
const deferred = new WeakMap<QueryClient, Map<string, QueryKey>>();

function writing(client: QueryClient): boolean {
  return client.isMutating({ mutationKey: [VAULT_SCOPE] }) > 0;
}

/** A press runs outside the vault queue, so the lane counts too. */
function busy(client: QueryClient): boolean {
  return writing(client) || laneBusy();
}

/**
 * Resolve once no vault write is pending and the lane holds no job. A
 * read awaits this before it touches the vault. An aborted read stops
 * waiting and rejects, so a cancelled read never reads the vault at all.
 */
export function vaultIdle(
  client: QueryClient,
  signal?: AbortSignal,
): Promise<void> {
  if (signal?.aborted) {
    return Promise.reject(signal.reason);
  }
  const lane = laneBusy();
  if (!lane && !writing(client)) {
    return Promise.resolve();
  }
  recordBreadcrumb(
    "read",
    lane ? "waited for the lane" : "waited for the vault queue",
  );
  return new Promise<void>((resolve, reject) => {
    const stop = () => {
      unsubscribe();
      stopLane();
      signal?.removeEventListener("abort", abort);
    };
    const abort = () => {
      stop();
      reject(signal?.reason);
    };
    const check = () => {
      if (!busy(client)) {
        stop();
        resolve();
      }
    };
    const unsubscribe = client.getMutationCache().subscribe(check);
    // A press is no vault mutation, so the lane says when it drains.
    const stopLane = onLaneEvent(check);
    signal?.addEventListener("abort", abort);
  });
}

/**
 * Cancel the read of `queryKey` for a write. When a read was in
 * flight, it is marked deferred. The cancel takes effect at once, so
 * the caller can write the cache right after this call returns.
 */
export function deferRead(
  client: QueryClient,
  queryKey: QueryKey,
): Promise<void> {
  const state = client.getQueryState(queryKey);
  if (state != null && state.fetchStatus !== "idle") {
    const keys = deferred.get(client) ?? new Map<string, QueryKey>();
    keys.set(hashKey(queryKey), queryKey);
    deferred.set(client, keys);
  }
  return client.cancelQueries({ queryKey, exact: true });
}

/**
 * Ask for a fresh read of `queryKey` once the vault queue and the lane
 * drain. A failed write with no read in flight uses it, so the file
 * wins over the rows the failure left. It registers only: nothing
 * cancels, because there is no read to cancel.
 */
export function readWhenIdle(client: QueryClient, queryKey: QueryKey): void {
  const keys = deferred.get(client) ?? new Map<string, QueryKey>();
  keys.set(hashKey(queryKey), queryKey);
  deferred.set(client, keys);
}

/**
 * Run again every read a write cancelled. Only the last vault write to
 * settle calls this. The read still waits for that write to leave the
 * pending state before it reads.
 */
export function runDeferredReads(client: QueryClient): void {
  const keys = deferred.get(client);
  if (keys == null) {
    return;
  }
  deferred.delete(client);
  if (keys.size === 0) {
    return;
  }
  recordBreadcrumb("read", "re-read after a write");
  for (const queryKey of keys.values()) {
    void client.refetchQueries({ queryKey, exact: true });
  }
}
