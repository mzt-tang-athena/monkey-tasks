import { migrate, type Clock, type Db, type PullResponse } from "@mzt-tang-athena/schemas";
import { dbFromExpo, WEB_PRAGMAS, type ExpoHandle } from "./driver";
import type { Landing } from "./landing";
import { announceCommit, clockOf, forgetClock, TASK_DB_FILE } from "./shared";
import {
  invokeWorkerAsync,
  invokeWorkerSync,
  workerMessageHandler,
} from "./worker-channel";

export { onTaskDbCommit, TASK_DB_FILE } from "./shared";

export const NOT_ISOLATED =
  "The task database needs a secure page. Open the app over https, or on localhost.";

export const OPEN_ELSEWHERE =
  "The task database is open in another tab. Close that tab, then reload this one.";

const LOCKED = /access handle/i;
const LANDING_LIMIT_MS = 60_000;

let worker: Worker | null = null;
let opened: Db | null = null;
let opening: Promise<void> | null = null;
let landing: Promise<void> | null = null;

function databaseWorker(): Worker {
  if (worker === null) {
    worker = new Worker(new URL("./worker", window.location.href));
    worker.addEventListener("message", workerMessageHandler);
  }
  return worker;
}

function handleTo(target: Worker): ExpoHandle {
  const ask = (type: keyof ExpoHandle, ...args: unknown[]) =>
    invokeWorkerSync(target, type, args);
  return {
    execSync: (source) => void ask("execSync", source),
    runSync: (source, ...params) => ask("runSync", source, ...params),
    getFirstSync: <T>(source: string, ...params: unknown[]) =>
      ask("getFirstSync", source, ...params) as T | null,
    getAllSync: <T>(source: string, ...params: unknown[]) =>
      ask("getAllSync", source, ...params) as T[],
  };
}

async function open(): Promise<void> {
  if (!globalThis.crossOriginIsolated) {
    throw new Error(NOT_ISOLATED);
  }
  const target = databaseWorker();
  try {
    await invokeWorkerAsync(target, "open", `./${TASK_DB_FILE}`);
  } catch (error) {
    throw error instanceof Error && LOCKED.test(error.message)
      ? new Error(OPEN_ELSEWHERE, { cause: error })
      : error;
  }
  const handle = handleTo(target);
  handle.execSync(WEB_PRAGMAS);
  const db = dbFromExpo(handle, announceCommit, () => forgetClock(db));
  migrate(db);
  opened = db;
}

export function prepareTaskDb(): Promise<void> {
  if (opened !== null) {
    return (landing ?? Promise.resolve()).catch(() => undefined);
  }
  opening ??= open().catch((error: unknown) => {
    opening = null;
    throw error;
  });
  return opening;
}

export function taskDbIsBusy(): boolean {
  return landing !== null;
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

async function landInWorker(order: Landing): Promise<void> {
  const target = databaseWorker();
  await invokeWorkerAsync(target, "land", order, LANDING_LIMIT_MS);
  const untilTheWorkerIsFree = ["SELECT 1"];
  await invokeWorkerAsync(target, "getFirstSync", untilTheWorkerIsFree, LANDING_LIMIT_MS);
}

export async function landPull(reply: PullResponse): Promise<void> {
  const { node } = openTaskClock();
  landing = landInWorker({ reply, node, now: Date.now() }).finally(() => {
    landing = null;
  });
  forgetClock(openTaskDb());
  await landing;
  announceCommit();
}
