import * as React from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useVault } from "@/lib/vault/vault-provider";
import type { TaskItem, WorkPatch } from "@/types/task";
import { applyPatch } from "../patch";
import { cachedRows } from "../query";
import { patchRow, rollbackRow, rowById, settleRow } from "../rows";
import {
  requireRow,
  useVaultMutation,
  type VaultMutationSpec,
} from "./use-vault-mutation";

export type PatchVariables = { id: string; patch: WorkPatch };

/** The row before the tap, and the revision the tap put on it. */
export type RowStep = { previous: TaskItem; token: string };

/** A task before and after one write. */
export type Written = { before: TaskItem; after: TaskItem };

const spec: VaultMutationSpec<PatchVariables, Written, RowStep | undefined> = {
  label: "change",
  optimistic(rows, { id, patch }) {
    const previous = rowById(rows, id);
    if (previous == null) {
      return { rows, context: undefined };
    }
    const updated = applyPatch(previous, patch);
    return {
      rows: patchRow(rows, id, () => updated),
      context: { previous, token: updated.rev },
    };
  },
  async run({ id, patch }, io) {
    requireRow(io.rows(), id);
    const written = await io.store.patch(id, patch);
    return { before: written.before, after: written.after };
  },
  settle: (rows, { id }, r, c) =>
    c == null ? rows : settleRow(rows, id, c.token, r.after),
  rollback: (rows, { id }, c) =>
    c == null ? rows : rollbackRow(rows, id, c.token, c.previous),
  alarms: (r) => [[r.before, r.after]],
};

export function usePatchTask(): (
  task: TaskItem,
  patch: WorkPatch,
) => Promise<void> {
  const client = useQueryClient();
  const { root } = useVault();
  const { mutateAsync } = useVaultMutation(spec);
  return React.useCallback(
    async (task, patch) => {
      const current = rowById(cachedRows(client, root), task.id) ?? task;
      if (applyPatch(current, patch) === current) {
        return;
      }
      await mutateAsync({ id: current.id, patch }).catch(() => undefined);
    },
    [client, root, mutateAsync],
  );
}
