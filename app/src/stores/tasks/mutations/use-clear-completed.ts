import * as React from "react";
import type { TaskItem } from "@/types/task";
import { insertRow, resolveId, rowById } from "../rows";
import { useRefreshTasks } from "../use-vault-read";
import {
  useVaultMutation,
  type AlarmMove,
  type VaultMutationSpec,
} from "./use-vault-mutation";

export type ClearCompletedVariables = { tasks: TaskItem[] };

export type Cleared = {
  removed: TaskItem[];
  kept: TaskItem[];
  notice?: string;
};

const spec: VaultMutationSpec<
  ClearCompletedVariables,
  Cleared,
  TaskItem[] | undefined
> = {
  label: "clear completed",
  optimistic(rows, { tasks }) {
    const gone = new Set(tasks.map((task) => task.id));
    const previous = rows.filter((row) => gone.has(row.id));
    if (previous.length === 0) {
      return { rows, context: undefined };
    }
    return {
      rows: rows.filter((row) => !gone.has(row.id)),
      context: previous,
    };
  },
  async run({ tasks }, io) {
    const rows = io.rows();
    return io.store.clearCompleted(
      tasks.map((task) => ({ ...task, id: resolveId(rows, task.id) })),
    );
  },
  settle(rows, _v, r) {
    return r.kept.reduce(
      (next, task) =>
        rowById(next, task.id) == null ? insertRow(next, task) : next,
      rows,
    );
  },
  rollback(rows, _v, previous) {
    return (previous ?? []).reduce(
      (next, task) =>
        rowById(next, task.id) == null ? insertRow(next, task) : next,
      rows,
    );
  },
  alarms(r): AlarmMove[] {
    return r.removed.map((task) => [task, null]);
  },
};

export function useClearCompleted(): (tasks: readonly TaskItem[]) => Promise<void> {
  const { mutateAsync } = useVaultMutation(spec);
  const refresh = useRefreshTasks();
  return React.useCallback(
    async (tasks) => {
      if (tasks.length === 0) {
        return;
      }
      try {
        await mutateAsync({ tasks: [...tasks] });
      } catch {
      } finally {
        await refresh();
      }
    },
    [mutateAsync, refresh],
  );
}
