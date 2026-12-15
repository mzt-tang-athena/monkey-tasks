import type { Db } from "@monkey-tasks/schemas";

export const TASK_DB_FILE = "tasks.db";

/**
 * The browser build has no driver yet. Ticket
 * `20261214-web-build-on-the-db` adds one, and nothing calls this
 * before then.
 */
export function openTaskDb(): Db {
  throw new Error("The task database has no web driver yet");
}
