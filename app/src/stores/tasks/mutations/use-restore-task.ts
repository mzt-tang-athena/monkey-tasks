import * as React from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useVault } from "@/lib/vault/vault-provider";
import type { TaskItem } from "@/types/task";
import { cachedRows } from "../query";
import { insertRow, pendingId, removeRow, rowById, settleRow } from "../rows";
import { taskFromText } from "../task-notes";
import type { DeletedTask } from "./use-delete-task";
import { useVaultMutation, type VaultMutationSpec } from "./use-vault-mutation";

type RestoreVariables = DeletedTask & { pendingUri: string };

const spec: VaultMutationSpec<RestoreVariables, TaskItem, undefined> = {
  label: "restore",
  // The editor's toast reports a failed restore.
  listed: false,
  optimistic: (rows, { row, pendingUri }) => ({
    rows: insertRow(rows, { ...row, uri: pendingUri }),
    context: undefined,
  }),
  async run({ row, text }, io) {
    // The same folder and file name. A provider that finds the name
    // taken again picks another, and the row follows the file it made.
    const made = await io.adapter.create(
      io.adapter.parentOf(row.uri),
      row.fileName,
      text,
    );
    return (
      taskFromText(
        {
          id: row.id,
          uri: made.uri,
          fileName: made.fileName,
          name: made.fileName.replace(/\.md$/, ""),
          ...(row.folder == null ? {} : { folder: row.folder }),
        },
        text,
      ) ?? {
        ...row,
        uri: made.uri,
        fileName: made.fileName,
        name: made.fileName.replace(/\.md$/, ""),
        text,
      }
    );
  },
  settle: (rows, { row }, restored) => settleRow(rows, row.id, row.text, restored),
  rollback: (rows, { row }) => removeRow(rows, row.id),
  // The note is back, so its alarms are too.
  alarms: (restored) => [[null, restored]],
};

/**
 * Put a deleted note back, with the exact text it held. The row shows
 * at once and leaves again when the write fails. The promise rejects
 * on a failure.
 */
export function useRestoreTask(): (deleted: DeletedTask) => Promise<TaskItem> {
  const client = useQueryClient();
  const { root } = useVault();
  const { mutateAsync } = useVaultMutation(spec);
  return React.useCallback(
    ({ row, text }) => {
      const pendingUri = pendingId();
      const taken = rowById(cachedRows(client, root), row.id) != null;
      const id = taken ? pendingUri : row.id;
      return mutateAsync({ row: { ...row, id }, text, pendingUri });
    },
    [client, root, mutateAsync],
  );
}
