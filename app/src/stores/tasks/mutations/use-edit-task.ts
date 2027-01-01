import * as React from "react";
import type { EditField, SeenTask } from "@/lib/task-edit";
import { onlyThisNote } from "@/lib/vault/only-this-note";
import { saveTaskEdit, type Shown } from "@/lib/vault/save-task-edit";
import type { TaskEdit, TaskItem } from "@/types/task";
import { rowById, settleRow } from "../rows";
import {
  requireRow,
  useVaultMutation,
  type VaultMutationSpec,
} from "./use-vault-mutation";
import type { Written } from "./use-patch-task";

export type EditVariables = {
  id: string;
  edit: TaskEdit;
  base: TaskItem;
  expected: Partial<SeenTask>;
  taken: readonly EditField[];
  shown?: Shown;
};

const spec: VaultMutationSpec<EditVariables, Written, string | undefined> = {
  label: "edit",
  // The editor waits for the save and shows a refusal itself.
  listed: false,
  optimistic: (rows, { id }) => ({ rows, context: rowById(rows, id)?.text }),
  async run({ id, edit, base, expected, taken, shown }, io) {
    const before = requireRow(io.rows(), id);
    const note = onlyThisNote(io.adapter, before, io.rows());
    const after = await saveTaskEdit(note, before, edit, base, expected, taken, shown);
    return { before, after };
  },
  settle: (rows, { id }, r, shown, isLastWrite) => {
    const text = isLastWrite ? rowById(rows, id)?.text : shown;
    return text == null ? rows : settleRow(rows, id, text, r.after);
  },
  // The alarm ids are keyed by uri, so a renamed note drops its old
  // alarms before the new uri schedules its own.
  alarms: (r) =>
    r.before.uri === r.after.uri
      ? [[r.before, r.after]]
      : [
          [r.before, null],
          [null, r.after],
        ],
};

/**
 * Save the editor's fields to the note. No optimistic step: the editor
 * shows its draft itself. The promise gives the row as written, whose
 * text the next save expects, and rejects when the save fails.
 */
export function useEditTask(): (
  task: TaskItem,
  edit: TaskEdit,
  base?: TaskItem,
  expected?: Partial<SeenTask>,
  taken?: readonly EditField[],
  shown?: Shown,
) => Promise<TaskItem> {
  const { mutateAsync } = useVaultMutation(spec);
  return React.useCallback(
    async (task, edit, base = task, expected = {}, taken = [], shown) => {
      const { after } = await mutateAsync({ id: task.id, edit, base, expected, taken, shown });
      return after;
    },
    [mutateAsync],
  );
}
