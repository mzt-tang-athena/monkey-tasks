import * as React from "react";
import type { TaskItem } from "@/types/task";
import { insertRow, removeRow, rowById, settleRow } from "../rows";
import type { DeletedTask } from "../task-store";
import { useVaultMutation, type VaultMutationSpec } from "./use-vault-mutation";

const spec: VaultMutationSpec<DeletedTask, TaskItem, TaskItem | undefined> = {
  label: "restore",
  listed: false,
  optimistic(rows, { row }) {
    if (rowById(rows, row.id) != null) {
      return { rows, context: undefined };
    }
    return { rows: insertRow(rows, row), context: row };
  },
  async run(deleted, io) {
    return io.store.restore(deleted);
  },
  settle: (rows, { row }, restored) => settleRow(rows, row.id, row.rev, restored),
  rollback(rows, _v, shown) {
    return shown == null ? rows : removeRow(rows, shown.id);
  },
  alarms: (restored) => [[null, restored]],
};

export function useRestoreTask(): (deleted: DeletedTask) => Promise<TaskItem> {
  const { mutateAsync } = useVaultMutation(spec);
  return React.useCallback((deleted) => mutateAsync(deleted), [mutateAsync]);
}
