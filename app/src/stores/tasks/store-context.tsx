import * as React from "react";
import { useVault } from "@/lib/vault/vault-provider";
import { createVaultTaskStore } from "./vault-store";
import type { TaskStore } from "./task-store";

export const TaskStoreContext = React.createContext<TaskStore | null>(null);

export function useTaskStore(): TaskStore {
  const given = React.useContext(TaskStoreContext);
  const { adapter, root } = useVault();
  const fallback = React.useMemo(
    () => createVaultTaskStore(adapter, root),
    [adapter, root],
  );
  return given ?? fallback;
}
