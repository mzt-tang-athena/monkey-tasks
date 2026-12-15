import {
  queryOptions,
  replaceEqualDeep,
  type QueryClient,
} from "@tanstack/react-query";
import type { TaskItem } from "@/types/task";
import type { TaskStore, TaskSnapshot } from "./task-store";
import { vaultIdle } from "@/lib/vault/read-gate";

/** What the list query caches: the rows and the lists that become tabs. */
export type TaskListData = TaskSnapshot;

/** The first part of every task list key. */
export const TASKS_KEY = "tasks";

/** The cache entry for the rows read from one granted root. */
export function tasksKey(root: string | null): readonly [string, string | null] {
  return [TASKS_KEY, root];
}

/** Keep unchanged row objects, so a row that did not change does not render again. */
export function shareRows(old: unknown, next: unknown): unknown {
  return replaceEqualDeep(old, next);
}

/** The rows in the cache now, or none before the first read. */
export function cachedRows(
  client: QueryClient,
  root: string | null,
): TaskItem[] {
  return client.getQueryData<TaskListData>(tasksKey(root))?.tasks ?? [];
}

/**
 * The read of one granted root. It waits until no write is pending,
 * then loads the store. With no root there is nothing to read.
 */
export function tasksQueryOptions(
  store: TaskStore,
  root: string | null,
  client: QueryClient,
) {
  return queryOptions({
    queryKey: tasksKey(root),
    queryFn: async ({ signal }): Promise<TaskListData> => {
      await vaultIdle(client, signal);
      return store.load(signal);
    },
    enabled: root != null,
    networkMode: "always",
    refetchOnWindowFocus: "always",
    structuralSharing: shareRows,
  });
}
