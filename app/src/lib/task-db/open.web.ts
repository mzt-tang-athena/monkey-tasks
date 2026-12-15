import { openDatabaseAsync } from "expo-sqlite";
import { migrate, type Clock, type Db } from "@monkey-tasks/schemas";
import { dbFromExpo, WEB_PRAGMAS } from "./driver";
import { announceCommit, clockOf, TASK_DB_FILE } from "./shared";

export { onTaskDbCommit, TASK_DB_FILE } from "./shared";

export const NOT_ISOLATED =
  "The task database needs a secure page. Open the app over https, or on localhost.";

export const OPEN_ELSEWHERE =
  "The task database is open in another tab. Close that tab, then reload this one.";

// The browser lets one tab hold the file at a time.
const LOCKED = /access handle/i;

let opened: Db | null = null;
let opening: Promise<void> | null = null;

// expo-sqlite's synchronous calls on web spin on a SharedArrayBuffer while
// a worker answers. The first call also loads the wasm, and the spin gives
// up before it ends. So the page opens the database asynchronously first.
// Every call after that finds a warm worker.
async function open(): Promise<void> {
  if (!globalThis.crossOriginIsolated) {
    throw new Error(NOT_ISOLATED);
  }
  let handle: Awaited<ReturnType<typeof openDatabaseAsync>>;
  try {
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
