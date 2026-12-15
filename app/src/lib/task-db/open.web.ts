import { migrate, type Clock, type Db } from "@monkey-tasks/schemas";
import { dbFromExpo, WEB_PRAGMAS } from "./driver";
import { announceCommit, clockOf, TASK_DB_FILE } from "./shared";

export { onTaskDbCommit, onTaskDbPull, TASK_DB_FILE } from "./shared";

type WebHandle = Awaited<
  ReturnType<typeof import("expo-sqlite").openDatabaseAsync>
>;

export const NOT_ISOLATED =
  "The task database needs a secure page. Open the app over https, or on localhost.";

export const OPEN_ELSEWHERE =
  "The task database is open in another tab. Close that tab, then reload this one.";

const LOCKED = /access handle/i;

let opened: Db | null = null;
let opening: Promise<void> | null = null;

async function open(): Promise<void> {
  if (!globalThis.crossOriginIsolated) {
    throw new Error(NOT_ISOLATED);
  }
  let handle: WebHandle;
  try {
    const { openDatabaseAsync } = await import("expo-sqlite");
    handle = await openDatabaseAsync(TASK_DB_FILE);
  } catch (error) {
    throw error instanceof Error && LOCKED.test(error.message)
      ? new Error(OPEN_ELSEWHERE, { cause: error })
      : error;
  }
  try {
    handle.execSync(WEB_PRAGMAS);
    const db = dbFromExpo(handle, announceCommit);
    migrate(db);
    opened = db;
  } catch (error) {
    try {
      await handle.closeAsync();
    } catch {}
    throw error;
  }
}

export function prepareTaskDb(): Promise<void> {
  if (opened !== null) {
    return Promise.resolve();
  }
  opening ??= open().catch((error: unknown) => {
    opening = null;
    throw error;
  });
  return opening;
}

export function openTaskDb(): Db {
  if (opened === null) {
    throw new Error("The task database is still opening");
  }
  return opened;
}

export function openTaskClock(): Clock {
  return clockOf(openTaskDb(), "web");
}
