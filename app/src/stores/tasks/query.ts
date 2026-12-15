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

/** The cache entry for the rows in the task database. */
export function tasksKey(): readonly [string] {
  return [TASKS_KEY];
}

/** Keep unchanged row objects, so a row that did not change does not render again. */
export function shareRows(old: unknown, next: unknown): unknown {
  return replaceEqualDeep(old, next);
}

/** The rows in the cache now, or none before the first read. */
export function cachedRows(client: QueryClient): TaskItem[] {
  return client.getQueryData<TaskListData>(tasksKey())?.tasks ?? [];
}

/**
 * The read of the task database. It waits until no write is pending,
 * then loads the store.
 */
export function tasksQueryOptions(store: TaskStore, client: QueryClient) {
  return queryOptions({
    queryKey: tasksKey(),
    queryFn: async ({ signal }): Promise<TaskListData> => {
      await vaultIdle(client, signal);
      return store.load(signal);
    },
    networkMode: "always",
    refetchOnWindowFocus: "always",
    structuralSharing: shareRows,
  });
}
