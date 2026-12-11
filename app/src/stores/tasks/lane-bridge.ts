import type { QueryClient } from "@tanstack/react-query";
import { onLaneEvent } from "@/lib/vault/lane";
import { VAULT_SCOPE, deferRead, runDeferredReads } from "@/lib/vault/read-gate";
import { tasksKey } from "./query";

/**
 * Keep the cached task read off a note the lane is writing (ADR
 * 20261210-how-the-app-writes-the-vault). A press runs outside the
 * vault queue, so the cache would otherwise hold a read that started
 * before the press. The lane has no query client, so it says when a job
 * starts and when its queue drains, and this listener bridges the two.
 *
 * The listener never holds the lane. A press's start defers the task
 * read and returns without awaiting it, because a press puts nothing in
 * the cache. A vault-queue write defers its own read in `onMutate`. An
 * idle runs the reads only when no vault mutation is pending either, so
 * a write's own deferred read still waits for that write to settle.
 *
 * Only the cached task read is bridged. A press writes task notes
 * alone. The task editor keeps its text check for a press that lands
 * while it is open.
 */
export function watchLaneForReads(
  client: QueryClient,
  root: string | null,
): () => void {
  return onLaneEvent((event) => {
    if (event.state === "start") {
      if (event.defersTaskRead) {
        void deferRead(client, tasksKey(root));
      }
      return;
    }
    if (!client.isMutating({ mutationKey: [VAULT_SCOPE] })) {
      runDeferredReads(client);
    }
  });
}
