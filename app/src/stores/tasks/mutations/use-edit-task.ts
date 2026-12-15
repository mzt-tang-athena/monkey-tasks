import * as React from "react";
import type { TaskEdit, TaskItem } from "@/types/task";
import { settleRow } from "../rows";
import {
  requireRow,
  useVaultMutation,
  type VaultMutationSpec,
} from "./use-vault-mutation";
import type { Written } from "./use-patch-task";

export type EditVariables = {
  id: string;
  edit: TaskEdit;
  /** The content revision the editor seeded its draft from. */
  expected: string;
};

const spec: VaultMutationSpec<EditVariables, Written, undefined> = {
  label: "edit",
  listed: false,
  async run({ id, edit, expected }, io) {
    requireRow(io.rows(), id);
    return io.store.saveEdit(id, edit, expected);
  },
  settle: (rows, { id, expected }, r) =>
    settleRow(rows, id, expected, r.after),
  alarms: (r) =>
    r.before.id === r.after.id
      ? [[r.before, r.after]]
      : [
          [r.before, null],
          [null, r.after],
        ],
};

export function useEditTask(): (
  task: TaskItem,
  edit: TaskEdit,
  expected?: string,
) => Promise<TaskItem> {
  const { mutateAsync } = useVaultMutation(spec);
  return React.useCallback(
    async (task, edit, expected) => {
      const { after } = await mutateAsync({
        id: task.id,
        edit,
        expected: expected ?? task.rev,
      });
      return after;
    },
    [mutateAsync],
  );
}
