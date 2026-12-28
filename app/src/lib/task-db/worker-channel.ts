import { deserialize, serialize } from "expo-sqlite-web/SyncSerializer";
import {
  invokeWorkerAsync as askWorker,
  sendWorkerResult as postWorkerResult,
  type WorkerReply,
} from "expo-sqlite-web/WorkerChannel";

export { workerMessageHandler } from "expo-sqlite-web/WorkerChannel";

export const WORKER_NOT_STARTED =
  "The task database did not start. Reload the page.";

export const WORKER_NOT_ANSWERING =
  "The task database stopped answering. Reload the page.";

const ANSWER_LIMIT_MS = 15_000;
const PENDING = 1;
const ANSWERED = 2;
const SPINS_PER_CLOCK_READ = 4096;
const LENGTH_BYTES = 4;
const FIRST_ANSWER_BYTES = 1024 * 1024;
const LONGEST_ANSWER_BYTES = 64 * 1024 * 1024;

export type WorkerMessage = {
  id: number;
  type: string;
  data: unknown;
  isSync: boolean;
  lockBuffer: SharedArrayBuffer;
  resultBuffer: SharedArrayBuffer;
};

type Link = {
  lock: Int32Array<SharedArrayBuffer>;
  answer: SharedArrayBuffer;
  lost?: Error;
  whenLost: Promise<never>;
  lose: (reason: Error) => Error;
};

const links = new WeakMap<Worker, Link>();

function linkTo(worker: Worker): Link {
  const known = links.get(worker);
  if (known !== undefined) {
    return known;
  }
  let reject: (reason: Error) => void;
  const whenLost = new Promise<never>((_, rejectPromise) => {
    reject = rejectPromise;
  });
  whenLost.catch(() => undefined);
  const link: Link = {
    lock: new Int32Array(new SharedArrayBuffer(4)),
    answer: new SharedArrayBuffer(FIRST_ANSWER_BYTES, {
      maxByteLength: LONGEST_ANSWER_BYTES,
    }),
    whenLost,
    lose(reason) {
      link.lost = reason;
      worker.terminate();
      reject(reason);
      return reason;
    },
  };
  const failStart = (event: ErrorEvent) => {
    link.lose(new Error(WORKER_NOT_STARTED, { cause: event.message }));
  };
  worker.addEventListener("error", failStart, { once: true });
  worker.addEventListener(
    "message",
    () => worker.removeEventListener("error", failStart),
    { once: true },
  );
  links.set(worker, link);
  return link;
}

export function invokeWorkerAsync(
  worker: Worker,
  type: string,
  data: unknown,
  limitMs?: number,
): Promise<unknown> {
  const link = linkTo(worker);
  const answer = Promise.race([link.whenLost, askWorker(worker, type, data)]);
  if (limitMs === undefined) {
    return answer;
  }
  const timer = setTimeout(
    () => link.lose(new Error(WORKER_NOT_ANSWERING)),
    limitMs,
  );
  return answer.finally(() => clearTimeout(timer));
}

export function invokeWorkerSync(
  worker: Worker,
  type: string,
  data: unknown,
): unknown {
  const link = linkTo(worker);
  if (link.lost !== undefined) {
    throw link.lost;
  }
  const { lock, answer } = link;
  Atomics.store(lock, 0, PENDING);
  worker.postMessage({
    type,
    id: 0,
    data,
    isSync: true,
    lockBuffer: lock.buffer,
    resultBuffer: answer,
  });
  if (!answered(lock)) {
    throw link.lose(new Error(WORKER_NOT_ANSWERING));
  }
  const length = new Uint32Array(answer, 0, 1)[0];
  const bytes = new Uint8Array(answer, LENGTH_BYTES, length).slice();
  const { result, error } = deserialize<{ result: unknown; error?: string }>(
    new TextDecoder().decode(bytes),
  );
  if (error) {
    throw new Error(error);
  }
  return result;
}

export function sendWorkerResult(reply: WorkerReply): void {
  const { result, error, syncTrait } = reply;
  if (syncTrait === undefined) {
    postWorkerResult(reply);
    return;
  }
  const { lockBuffer, resultBuffer } = syncTrait;
  let bytes = encode(
    error === null ? { result } : { error: error.message || String(error) },
  );
  if (!makeRoom(resultBuffer, LENGTH_BYTES + bytes.length)) {
    bytes = encode({
      error: `The task database's answer is too long: ${bytes.length} bytes.`,
    });
  }
  new Uint32Array(resultBuffer, 0, 1)[0] = bytes.length;
  new Uint8Array(resultBuffer).set(bytes, LENGTH_BYTES);
  Atomics.store(new Int32Array(lockBuffer), 0, ANSWERED);
}

function encode(answer: { result: unknown } | { error: string }) {
  return new TextEncoder().encode(serialize(answer));
}

function makeRoom(buffer: SharedArrayBuffer, bytes: number): boolean {
  if (bytes <= buffer.byteLength) {
    return true;
  }
  try {
    buffer.grow(bytes);
    return true;
  } catch {
    return false;
  }
}

function answered(lock: Int32Array): boolean {
  const deadline = performance.now() + ANSWER_LIMIT_MS;
  for (let spins = 1; Atomics.load(lock, 0) === PENDING; spins++) {
    if (spins % SPINS_PER_CLOCK_READ === 0 && performance.now() > deadline) {
      return false;
    }
    Atomics.pause?.();
  }
  return true;
}
