import * as React from "react";
import { openTaskStore } from "./open-store";
import type { TaskStore } from "./task-store";

export const TaskStoreContext = React.createContext<TaskStore | null>(null);

export function useTaskStore(): TaskStore {
  return React.useContext(TaskStoreContext) ?? openTaskStore();
}
