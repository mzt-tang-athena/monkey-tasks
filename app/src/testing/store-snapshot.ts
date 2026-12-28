import * as React from "react";
import { tickTargetOf } from "@/lib/work-rules";
import { useDeleteTask } from "@/stores/tasks/mutations/use-delete-task";
import { useRestoreTask } from "@/stores/tasks/mutations/use-restore-task";
import { useCaptureTask } from "@/stores/tasks/mutations/use-capture-task";
import { useClearCompleted } from "@/stores/tasks/mutations/use-clear-completed";
import { useEditTask } from "@/stores/tasks/mutations/use-edit-task";
import { usePatchTask } from "@/stores/tasks/mutations/use-patch-task";
import { useReorderSection } from "@/stores/tasks/mutations/use-reorder-section";
import { useTickTask } from "@/stores/tasks/mutations/use-tick-task";
import {
  useStoreMeta,
  useTaskList,
  type StoreMeta,
} from "@/stores/tasks/task-state";
import {
  useVaultFailures,
  type VaultFailure,
} from "@/stores/tasks/use-vault-failures";
import { useGrantFolder, useRefreshTasks } from "@/stores/tasks/use-vault-read";
import type { TaskItem } from "@/types/task";

/** The store as one screen sees it: rows, meta, writes and failures. */
export type StoreSnapshot = StoreMeta & {
  tasks: TaskItem[];
  toggle: (shown: TaskItem) => Promise<void>;
  patch: ReturnType<typeof usePatchTask>;
  reorder: ReturnType<typeof useReorderSection>;
  capture: ReturnType<typeof useCaptureTask>;
  edit: ReturnType<typeof useEditTask>;
  clear: ReturnType<typeof useClearCompleted>;
  remove: ReturnType<typeof useDeleteTask>;
  restore: ReturnType<typeof useRestoreTask>;
  refresh: ReturnType<typeof useRefreshTasks>;
  grant: ReturnType<typeof useGrantFolder>;
  failures: VaultFailure[];
};

/**
 * Every store hook a screen calls, read in one place. A store test's
 * probe component renders this under the providers and keeps the
 * result, so the test drives the store the way a screen does.
 */
export function useStoreSnapshot(): StoreSnapshot {
  const tick = useTickTask();
  const toggle = React.useCallback(
    (shown: TaskItem) => tick(shown, tickTargetOf(shown)),
    [tick],
  );
  return {
    ...useStoreMeta(),
    tasks: useTaskList(),
    toggle,
    patch: usePatchTask(),
    reorder: useReorderSection(),
    capture: useCaptureTask(),
    edit: useEditTask(),
    clear: useClearCompleted(),
    remove: useDeleteTask(),
    restore: useRestoreTask(),
    refresh: useRefreshTasks(),
    grant: useGrantFolder(),
    failures: useVaultFailures(),
  };
}
