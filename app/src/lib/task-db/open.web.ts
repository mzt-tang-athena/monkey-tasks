import type { Clock, Db } from "@monkey-tasks/schemas";

export const TASK_DB_FILE = "tasks.db";

// Ticket 20261214-web-build-on-the-db adds the browser driver.
export function openTaskDb(): Db {
  throw new Error("The task database has no web driver yet");
}

export function openTaskClock(): Clock {
  throw new Error("The task database has no web driver yet");
}

export function onTaskDbCommit(): () => void {
  return () => undefined;
}
