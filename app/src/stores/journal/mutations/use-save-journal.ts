import * as React from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { dailyPath, editNote } from "@/lib/journal/daily-note";
import type { JournalEdit } from "@/lib/journal/format";
import { NoteChangedError } from "@/lib/vault/notes";
import { VAULT_SCOPE, runDeferredReads } from "@/lib/vault/read-gate";
import { runInLane } from "@/lib/vault/lane";
import { useVault } from "@/lib/vault/vault-provider";
import { cachedNote, journalKey } from "../query";

/**
 * The journal's one write. The page puts the planned text in the cache
 * in the same frame as the keystroke that saves, and the file work
 * runs behind it.
 *
 * The cached text is the single source of truth, and the optimistic
 * step is `planEdit`, the same function the file write uses, so the
 * line on screen is the line that lands.
 *
 * The write shares `VAULT_SCOPE` with the task writes, so the vault is
 * never written twice at once. It stays out of the Lists failure
 * banner: the page shows this failure with the text kept.
 */

export type SaveVars = {
  day?: string;
  /** The note's text the edit was planned against. */
  base: string;
  /** The text the cache holds after the optimistic step. */
  next: string;
  edit: JournalEdit;
};

/**
 * Save one edit. The promise rejects when the write fails, so the page
 * keeps the text and offers a retry. A retry is a new call, so it
 * re-reads the note and never clobbers another app's edit.
 */
export function useSaveJournal(
  today: string,
): (vars: SaveVars) => Promise<void> {
  const client = useQueryClient();
  const { adapter, root } = useVault();

  const { mutateAsync } = useMutation<
    { text: string; outcome: "written" | "unchanged" | "stale" },
    Error,
    Required<SaveVars>
  >({
    mutationKey: [VAULT_SCOPE, "journal edit"],
    scope: { id: VAULT_SCOPE },
    networkMode: "always",
    meta: { label: "journal edit", listed: false },
    mutationFn: async ({ day, base, edit }) => {
      if (root == null) {
        throw new Error("connect a vault folder first");
      }
      const result = await runInLane("journal edit", adapter, (vault) =>
        editNote(vault, root, { day, base, edit }),
      );
      if (result.outcome === "stale") {
        throw new NoteChangedError(dailyPath(day));
      }
      return result;
    },
    onSuccess: (result, { day }) => {
      // While another vault write waits behind this one the cache may
      // hold a newer line: keep it. The last write settles the cache on
      // the file, which is then the truth.
      if (client.isMutating({ mutationKey: [VAULT_SCOPE] }) > 1) {
        return;
      }
      client.setQueryData<string>(journalKey(root, day), result.text);
    },
    onError: (error, { day, base, next }) => {
      const key = journalKey(root, day);
      // Undo only if the cache still holds this write's text. A newer
      // optimistic line keeps its own rollback.
      if (cachedNote(client, root, day) === next) {
        client.setQueryData<string>(key, base);
      }
      // Another app wrote the note between our read and our write. Read
      // it again, so the page shows the real note before a retry.
      if (error instanceof NoteChangedError) {
        void client.invalidateQueries({ queryKey: key, exact: true });
      }
    },
    onSettled: () => {
      if (client.isMutating({ mutationKey: [VAULT_SCOPE] }) <= 1) {
        runDeferredReads(client);
      }
    },
  });

  return React.useCallback(
    async (vars: SaveVars) => {
      await mutateAsync({ day: today, ...vars });
    },
    [mutateAsync, today],
  );
}
