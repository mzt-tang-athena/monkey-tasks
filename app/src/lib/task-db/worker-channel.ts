import { deserialize } from "expo-sqlite-web/SyncSerializer";
import { invokeWorkerAsync as askWorker } from "expo-sqlite-web/WorkerChannel";

export {
  sendWorkerResult,
  workerMessageHandler,
} from "expo-sqlite-web/WorkerChannel";

export const WORKER_NOT_STARTED =
  "The task database did not start. Reload the page.";

export const WORKER_NOT_ANSWERING =
  "The task database stopped answering. Reload the page.";

export const ANSWER_LIMIT_MS = 15_000;

const PENDING = 1;
const SPINS_PER_CLOCK_READ = 4096;
const LENGTH_BYTES = 4;
const RESULT_BYTES = 1024 * 1024;

const starts = new WeakMap<Worker, Promise<void>>();

function workerStarted(worker: Worker): Promise<void> {
  let started = starts.get(worker);
  if (started === undefined) {
    started = new Promise<void>((resolve, reject) => {
      worker.addEventListener("message", () => resolve(), { once: true });
      worker.addEventListener(
        "error",
        (event) =>
          reject(new Error(WORKER_NOT_STARTED, { cause: event.message })),
        { once: true },
      );
    });
    starts.set(worker, started);
  }
  return started;
}

export async function invokeWorkerAsync(
  worker: Worker,
  type: string,
  data: unknown,
): Promise<unknown> {
  const started = workerStarted(worker);
  const answer = askWorker(worker, type, data);
  await Promise.race([answer, started]);
  return answer;
}

export function invokeWorkerSync(
  worker: Worker,
  type: string,
  data: unknown,
): unknown {
  const lock = new Int32Array(new SharedArrayBuffer(4));
  const resultBuffer = new SharedArrayBuffer(RESULT_BYTES);
  Atomics.store(lock, 0, PENDING);
  worker.postMessage({
    type,
    id: 0,
    data,
    isSync: true,
    lockBuffer: lock.buffer,
    resultBuffer,
  });
  waitForAnswer(lock);
  const length = new Uint32Array(resultBuffer, 0, 1)[0];
  const bytes = new Uint8Array(resultBuffer, LENGTH_BYTES, length).slice();
  const { result, error } = deserialize<{ result: unknown; error?: string }>(
    new TextDecoder().decode(bytes),
  );
  if (error) {
    throw new Error(error);
  }
  return result;
}

function waitForAnswer(lock: Int32Array): void {
  const deadline = performance.now() + ANSWER_LIMIT_MS;
  for (let spins = 1; Atomics.load(lock, 0) === PENDING; spins++) {
    if (spins % SPINS_PER_CLOCK_READ === 0 && performance.now() > deadline) {
      throw new Error(WORKER_NOT_ANSWERING);
    }
    Atomics.pause?.();
  }
}
