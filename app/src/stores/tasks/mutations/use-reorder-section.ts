import * as React from "react";
import type { TaskItem } from "@/types/task";
import { applyPatch } from "../patch";
import { patchRow, rollbackRow, rowById, settleRow } from "../rows";
import {
  requireRow,
  useVaultMutation,
  type VaultMutationSpec,
} from "./use-vault-mutation";
import type { RowStep } from "./use-patch-task";

export type ReorderVariables = { changes: { id: string; order: number }[] };

type Steps = Map<string, RowStep>;

const spec: VaultMutationSpec<
  ReorderVariables,
  { id: string; after: TaskItem }[],
  Steps
> = {
  label: "reorder",
  optimistic(rows, { changes }) {
    const steps: Steps = new Map();
    let next = rows;
    for (const { id, order } of changes) {
      const previous = rowById(next, id);
      if (previous == null) {
        continue;
      }
      const updated = applyPatch(previous, { order });
      steps.set(id, { previous, token: updated.rev });
      next = patchRow(next, id, () => updated);
    }
    return { rows: next, context: steps };
  },
  async run({ changes }, io) {
    const moved = await io.store.reorder(
      changes.map(({ id, order }) => ({
        id: requireRow(io.rows(), id).id,
        order,
      })),
    );
    return moved.map(({ id, after }) => ({ id, after }));
  },
  settle: (rows, { changes }, moved, steps) =>
    moved.reduce((next, { after }, index) => {
      const { id } = changes[index];
      const step = steps?.get(id);
      return step == null ? next : settleRow(next, id, step.token, after);
    }, rows),
  rollback: (rows, _v, steps) =>
    [...(steps ?? new Map<string, RowStep>()).entries()].reduce(
      (next, [id, step]) => rollbackRow(next, id, step.token, step.previous),
      rows,
    ),
};

export function useReorderSection(): (
  changes: { task: TaskItem; order: number }[],
) => Promise<void> {
  const { mutateAsync } = useVaultMutation(spec);
  return React.useCallback(
    async (changes) => {
      if (changes.length === 0) {
        return;
      }
      await mutateAsync({
        changes: changes.map(({ task, order }) => ({ id: task.id, order })),
      }).catch(() => undefined);
    },
    [mutateAsync],
  );
}
