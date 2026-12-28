import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  invokeWorkerAsync,
  invokeWorkerSync,
  WORKER_NOT_ANSWERING,
  WORKER_NOT_STARTED,
  workerMessageHandler,
} from "./worker-channel";

type Ask = {
  id: number;
  lockBuffer: SharedArrayBuffer;
  resultBuffer: SharedArrayBuffer;
};

const ANSWERED = 2;

class FakeWorker extends EventTarget {
  asks: Ask[] = [];
  terminate = vi.fn();
  onAsk: (ask: Ask) => void = () => undefined;

  constructor() {
    super();
    this.addEventListener("message", (event) =>
      workerMessageHandler(event as MessageEvent),
    );
  }

  postMessage(ask: Ask) {
    this.asks.push(ask);
    this.onAsk(ask);
  }

  answer(data: object) {
    this.dispatchEvent(Object.assign(new Event("message"), { data }));
  }

  fail(message: string) {
    this.dispatchEvent(Object.assign(new Event("error"), { message }));
  }
}

function fakeWorker() {
  const fake = new FakeWorker();
  return { fake, worker: fake as unknown as Worker };
}

function answerSync(ask: Ask, answer: object) {
  const bytes = new TextEncoder().encode(JSON.stringify(answer));
  new Uint32Array(ask.resultBuffer, 0, 1)[0] = bytes.length;
  new Uint8Array(ask.resultBuffer).set(bytes, 4);
  Atomics.store(new Int32Array(ask.lockBuffer), 0, ANSWERED);
}

function tickOnEachRead(ms: number, onRead: (now: number) => void = () => undefined) {
  let now = -ms;
  return vi.spyOn(performance, "now").mockImplementation(() => {
    now += ms;
    onRead(now);
    return now;
  });
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("a synchronous call to the database worker", () => {
  it("returns the worker's result", () => {
    const { fake, worker } = fakeWorker();
    fake.onAsk = (ask) => answerSync(ask, { result: [1, "two"] });
    expect(invokeWorkerSync(worker, "step", {})).toEqual([1, "two"]);
  });

  it("throws the worker's error", () => {
    const { fake, worker } = fakeWorker();
    fake.onAsk = (ask) => answerSync(ask, { error: "disk full" });
    expect(() => invokeWorkerSync(worker, "run", {})).toThrow("disk full");
  });

  it("returns a result of nearly a megabyte", () => {
    const { fake, worker } = fakeWorker();
    const long = "x".repeat(1_000_000);
    fake.onAsk = (ask) => answerSync(ask, { result: long });
    expect(invokeWorkerSync(worker, "getAll", {})).toBe(long);
  });

  it("takes an answer that lands at 15 seconds", () => {
    const { fake, worker } = fakeWorker();
    tickOnEachRead(100, (now) => {
      if (now === 15_000) {
        answerSync(fake.asks[0], { result: "late" });
      }
    });
    expect(invokeWorkerSync(worker, "exec", {})).toBe("late");
  });

  it("gives up just after 15 seconds and ends the worker", () => {
    const { fake, worker } = fakeWorker();
    let read = 0;
    tickOnEachRead(100, (now) => (read = now));
    expect(() => invokeWorkerSync(worker, "exec", {})).toThrow(
      WORKER_NOT_ANSWERING,
    );
    expect(read).toBe(15_100);
    expect(fake.terminate).toHaveBeenCalledOnce();
  });

  it("fails at once after the worker stopped answering", () => {
    const { fake, worker } = fakeWorker();
    const clock = tickOnEachRead(1000);
    expect(() => invokeWorkerSync(worker, "exec", {})).toThrow();
    clock.mockClear();
    fake.onAsk = (ask) => answerSync(ask, { result: "too late" });
    expect(() => invokeWorkerSync(worker, "step", {})).toThrow(
      WORKER_NOT_ANSWERING,
    );
    expect(clock).not.toHaveBeenCalled();
    expect(fake.asks).toHaveLength(1);
  });
});

describe("an asynchronous call to a worker that stopped answering", () => {
  it("fails, whether it was already waiting or comes later", async () => {
    const { worker } = fakeWorker();
    const waiting = invokeWorkerAsync(worker, "exec", {});
    tickOnEachRead(1000);
    expect(() => invokeWorkerSync(worker, "exec", {})).toThrow();
    await expect(waiting).rejects.toThrow(WORKER_NOT_ANSWERING);
    await expect(invokeWorkerAsync(worker, "close", {})).rejects.toThrow(
      WORKER_NOT_ANSWERING,
    );
  });
});

describe("the first call to the database worker", () => {
  it("fails when the worker does not start, and so does the next", async () => {
    const { fake, worker } = fakeWorker();
    const first = invokeWorkerAsync(worker, "open", {});
    fake.fail("importScripts failed");
    await expect(first).rejects.toThrow(WORKER_NOT_STARTED);
    await expect(invokeWorkerAsync(worker, "open", {})).rejects.toThrow(
      WORKER_NOT_STARTED,
    );
  });

  it("keeps the worker's own answer and error once it runs", async () => {
    const { fake, worker } = fakeWorker();
    const first = invokeWorkerAsync(worker, "open", {});
    fake.answer({ id: fake.asks[0].id, result: "open" });
    await expect(first).resolves.toBe("open");
    const second = invokeWorkerAsync(worker, "close", {});
    fake.answer({ id: fake.asks[1].id, error: "not open" });
    await expect(second).rejects.toThrow("not open");
  });

  it("does not call a worker unstarted after it has answered", async () => {
    const { fake, worker } = fakeWorker();
    const first = invokeWorkerAsync(worker, "open", {});
    fake.answer({ id: fake.asks[0].id, result: "open" });
    await first;
    fake.fail("a later error");
    fake.onAsk = (ask) => answerSync(ask, { result: "still here" });
    expect(invokeWorkerSync(worker, "step", {})).toBe("still here");
    fake.onAsk = () => undefined;
    const second = invokeWorkerAsync(worker, "close", {});
    fake.answer({ id: fake.asks[2].id, result: "closed" });
    await expect(second).resolves.toBe("closed");
  });
});

describe("the wait this file replaces", () => {
  it("still counts pauses in the installed expo-sqlite", () => {
    const source = readFileSync(
      "node_modules/expo-sqlite/web/WorkerChannel.ts",
      "utf8",
    );
    expect(
      source,
      "expo-sqlite now waits by the clock. Replace the wait in worker-channel.ts with theirs, and keep the handling of a lost worker.",
    ).toContain("if (i > 1_000_000)");
  });
});
