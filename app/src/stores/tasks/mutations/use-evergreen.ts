import * as React from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useVault } from "@/lib/vault/vault-provider";
import type { TaskItem } from "@/types/task";
import { cachedRows } from "../query";
import { evergreenDraft, occurrenceDraft } from "../evergreen-drafts";
import { useCreateNote } from "./use-capture-task";

/** An evergreen the strip's Add makes: a name, and `makes: "[[tasks]]"`. */
export function useAddEvergreen(): (name: string) => Promise<void> {
  const create = useCreateNote();
  return React.useCallback((name) => create(evergreenDraft(name)), [create]);
}

/**
 * File names this session has claimed, by root. The optimistic row lands
 * in the cache a tick after the call, so two drops in one tick would
 * both read the same names and both take " (1)" from the provider. A
 * claim is taken before the write and dropped when it settles.
 */
const claims = new Map<string, Set<string>>();

function claimsOf(root: string | null): Set<string> {
  const key = String(root);
  const held = claims.get(key);
  if (held != null) {
    return held;
  }
  const next = new Set<string>();
  claims.set(key, next);
  return next;
}

/**
 * Write a task for an evergreen on a day. The evergreen is never
 * written: it stays in the strip for the next drop. Two drops on one
 * day take a counter, so each lands its own note. The promise never
 * rejects: a failure goes to the failure list.
 */
export function usePlaceEvergreen(): (
  evergreen: TaskItem,
  due: string,
) => Promise<void> {
  const client = useQueryClient();
  const { root } = useVault();
  const create = useCreateNote();
  return React.useCallback(
    async (evergreen, due) => {
      const held = claimsOf(root);
      const taken = new Set([
        ...cachedRows(client, root).map((row) => row.fileName),
        ...held,
      ]);
      const draft = occurrenceDraft(evergreen, due, taken);
      held.add(draft.fileName);
      await create(draft)
        .catch(() => undefined)
        .finally(() => held.delete(draft.fileName));
    },
    [client, root, create],
  );
}
