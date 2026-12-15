import * as React from "react";
import { useQueryClient } from "@tanstack/react-query";
import { tasksKey } from "./query";

/**
 * Read the task database again, as the pane's Reload does. The read
 * waits for the writes still pending.
 */
export function useRefreshTasks(): () => Promise<void> {
  const client = useQueryClient();
  return React.useCallback(async () => {
    await client.refetchQueries({ queryKey: tasksKey(), exact: true });
  }, [client]);
}
