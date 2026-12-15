import * as React from "react";
import type { TaskItem } from "@/types/task";
import { insertRow, landedId, removeRow, rowById } from "../rows";
import type { DeletedTask } from "../task-store";
import { useVaultMutation, type VaultMutationSpec } from "./use-vault-mutation";

export type { DeletedTask };

type DeleteVariables = {
  row: TaskItem;
};

const spec: VaultMutationSpec<
  DeleteVariables,
  DeletedTask,
  TaskItem | undefined
> = {
  label: "delete",
  listed: false,
  optimistic(rows, { row }) {
    const previous = rowById(rows, row.id);
    return { rows: removeRow(rows, row.id), context: previous };
  },
  async run({ row }, io) {
    return io.store.remove(landedId(row.id));
  },
  rollback(rows, _v, previous) {
    return previous == null || rowById(rows, previous.id) != null
      ? rows
      : insertRow(rows, previous);
  },
  alarms: (r) => [[r.row, null]],
};

export function useDeleteTask(): (row: TaskItem) => Promise<DeletedTask> {
  const { mutateAsync } = useVaultMutation(spec);
  return React.useCallback((row) => mutateAsync({ row }), [mutateAsync]);
}
