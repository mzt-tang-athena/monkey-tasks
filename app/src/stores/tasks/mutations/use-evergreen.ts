import * as React from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useVault } from "@/lib/vault/vault-provider";
import type { TaskItem } from "@/types/task";
import { cachedRows } from "../query";
import { evergreenDraft, occurrenceDraft } from "../evergreen-drafts";
import { useCreateNote } from "./use-capture-task";

/**
 * Make an evergreen from a name, as the strip's Add does. The promise
 * rejects when the note could not be made.
 */
export function useAddEvergreen(): (name: string) => Promise<void> {
  const create = useCreateNote();
  return React.useCallback((name) => create(evergreenDraft(name)), [create]);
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
      const taken = new Set(
        cachedRows(client, root).map((row) => row.fileName),
      );
      await create(occurrenceDraft(evergreen, due, taken)).catch(
        () => undefined,
      );
    },
    [client, root, create],
  );
}
