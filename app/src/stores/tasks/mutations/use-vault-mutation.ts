import { useMutation, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useVault } from "@/lib/vault/vault-provider";
import type { TaskItem } from "@/types/task";
import { cachedRows, tasksKey, type TaskListData } from "../query";
import {
  VAULT_SCOPE,
  deferRead,
  readWhenIdle,
  runDeferredReads,
} from "@/lib/vault/read-gate";
import { clearDropFailure } from "../alert-actions";
import { syncTaskReminders } from "../reminder-sync";
import { rowById } from "../rows";
import { useTaskStore } from "../store-context";
import type { TaskStore } from "../task-store";

/** What a write can reach while it runs. */
export type VaultIo = {
  store: TaskStore;
  /** The granted folder, or null when there is none. */
  root: string | null;
  /** The rows in the cache when this is called. */
  rows(): TaskItem[];
  /** The queue this write runs in, for the writes waiting behind it. */
  client: QueryClient;
};

/** One task's alarms before and after a write, for `syncTaskReminders`. */
export type AlarmMove = readonly [TaskItem | null, TaskItem | null];

/** What the failure list reads from a mutation's `meta`. */
export type VaultMeta = {
  label: string;
  /** False when the caller shows the failure itself. */
  listed: boolean;
};

export type VaultMutationSpec<V, R, C> = {
  label: string;
  listed?: boolean;
  refetchOnError?: boolean;
  optimistic?(rows: TaskItem[], v: V): { rows: TaskItem[]; context: C };
  run(v: V, io: VaultIo): Promise<R>;
  settle?(
    rows: TaskItem[],
    v: V,
    r: R,
    c: C | undefined,
    last: boolean,
  ): TaskItem[];
  rollback?(
    rows: TaskItem[],
    v: V,
    c: C | undefined,
    error: unknown,
  ): TaskItem[];
  alarms?(r: R): AlarmMove[];
  errorAlarms?(error: unknown, v: V): AlarmMove[];
};

function updateRows(
  client: QueryClient,
  root: string | null,
  change: (rows: TaskItem[]) => TaskItem[],
): void {
  client.setQueryData<TaskListData>(tasksKey(root), (old) => {
    const rows = old?.tasks ?? [];
    const next = change(rows);
    if (next === rows) {
      return old;
    }
    return {
      tasksDir: old?.tasksDir ?? null,
      tasks: next,
      lists: old?.lists ?? [],
      broken: old?.broken ?? [],
    };
  });
}

export function useVaultMutation<V, R, C = undefined>(
  spec: VaultMutationSpec<V, R, C>,
) {
  const client = useQueryClient();
  const { root } = useVault();
  const store = useTaskStore();
  const meta: VaultMeta = { label: spec.label, listed: spec.listed ?? true };
  return useMutation<R, Error, V, C | undefined>({
    mutationKey: [VAULT_SCOPE, spec.label],
    scope: { id: VAULT_SCOPE },
    networkMode: "always",
    gcTime: meta.listed ? Infinity : undefined,
    meta,
    onMutate: async (v) => {
      const cancelled = deferRead(client, tasksKey(root));
      let context: C | undefined;
      const { optimistic } = spec;
      if (optimistic != null) {
        updateRows(client, root, (rows) => {
          const step = optimistic(rows, v);
          context = step.context;
          return step.rows;
        });
      }
      await cancelled;
      return context;
    },
    mutationFn: (v) =>
      spec.run(v, {
        store,
        root,
        rows: () => cachedRows(client, root),
        client,
      }),
    onSuccess: (r, v, c) => {
      const { settle } = spec;
      if (settle != null) {
        const last = client.isMutating({ mutationKey: [VAULT_SCOPE] }) <= 1;
        updateRows(client, root, (rows) => settle(rows, v, r, c, last));
      }
      for (const [before, after] of spec.alarms?.(r) ?? []) {
        void syncTaskReminders(before, after);
        if (before != null && after?.data?.status === "[[dropped]]") {
          clearDropFailure(before.id);
        }
      }
    },
    onError: (error, v, c) => {
      const { rollback } = spec;
      if (rollback != null) {
        updateRows(client, root, (rows) => rollback(rows, v, c, error));
      }
      if (spec.refetchOnError === true) {
        readWhenIdle(client, tasksKey(root));
      }
      for (const [before, after] of spec.errorAlarms?.(error, v) ?? []) {
        void syncTaskReminders(before, after);
      }
    },
    onSettled: () => {
      if (client.isMutating({ mutationKey: [VAULT_SCOPE] }) <= 1) {
        runDeferredReads(client);
      }
    },
  });
}

export function requireRow(rows: readonly TaskItem[], id: string): TaskItem {
  const row = rowById(rows, id);
  if (row == null) {
    throw new Error("the task is no longer in the list");
  }
  return row;
}

export { messageOf } from "../task-actions";
