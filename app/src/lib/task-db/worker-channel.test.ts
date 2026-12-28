import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  invokeWorkerAsync,
  invokeWorkerSync,
  sendWorkerResult,
  WORKER_NOT_ANSWERING,
  WORKER_NOT_STARTED,
  workerMessageHandler,
} from "./worker-channel";

type Ask = {
  id: number;
  lockBuffer: SharedArrayBuffer;
  resultBuffer: SharedArrayBuffer;
};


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

function answerSync(ask: Ask, answer: { result?: unknown; error?: Error }) {
  sendWorkerResult({
    id: ask.id,
    result: answer.result ?? null,
    error: answer.error ?? null,
    syncTrait: { lockBuffer: ask.lockBuffer, resultBuffer: ask.resultBuffer },
  });
}

function replaceSharedMemory(make: (bytes: number) => SharedArrayBuffer) {
  vi.stubGlobal(
    "SharedArrayBuffer",
    class {
      constructor(bytes: number) {
        return make(bytes);
      }
    },
  );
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
  vi.unstubAllGlobals();
});

describe("a synchronous call to the database worker", () => {
  it("returns the worker's result", () => {
    const { fake, worker } = fakeWorker();
    fake.onAsk = (ask) => answerSync(ask, { result: [1, "two"] });
    expect(invokeWorkerSync(worker, "step", {})).toEqual([1, "two"]);
  });

  it("throws the worker's error", () => {
    const { fake, worker } = fakeWorker();
    fake.onAsk = (ask) => answerSync(ask, { error: new Error("disk full") });
    expect(() => invokeWorkerSync(worker, "run", {})).toThrow(/^disk full$/);
    fake.onAsk = (ask) => answerSync(ask, { error: new RangeError("") });
    expect(() => invokeWorkerSync(worker, "run", {})).toThrow("RangeError");
  });

  it("still answers when the page can get no more shared memory", () => {
    const { fake, worker } = fakeWorker();
    fake.onAsk = (ask) => answerSync(ask, { result: "here" });
    expect(invokeWorkerSync(worker, "prepare", {})).toBe("here");
    replaceSharedMemory(() => {
      throw new RangeError("Array buffer allocation failed");
    });
    expect(invokeWorkerSync(worker, "step", {})).toBe("here");
  });

  it("returns an answer of several megabytes whole", () => {
    const { fake, worker } = fakeWorker();
    const rows = Array.from({ length: 50_000 }, (_, at) => [
      at,
      `tāima ${at}`.repeat(6),
    ]);
    fake.onAsk = (ask) => answerSync(ask, { result: rows });
    expect(invokeWorkerSync(worker, "getAll", {})).toEqual(rows);
  });

  it("names an answer past 64 MiB as too long, then takes one that just fits", () => {
    const { fake, worker } = fakeWorker();
    const lengthAndQuotes = 4 + '{"result":""}'.length;
    const fits = "x".repeat(64 * 1024 * 1024 - lengthAndQuotes);
    fake.onAsk = (ask) => answerSync(ask, { result: `${fits}x` });
    expect(() => invokeWorkerSync(worker, "getAll", {})).toThrow(
      "The task database's answer is too long: 67108861 bytes.",
    );
    fake.onAsk = (ask) => answerSync(ask, { result: fits });
    expect(invokeWorkerSync(worker, "getAll", {}) === fits).toBe(true);
  });

  it("names a long answer as too long where shared memory cannot grow", () => {
    const { fake, worker } = fakeWorker();
    const Fixed = SharedArrayBuffer;
    replaceSharedMemory((bytes) => new Fixed(bytes));
    fake.onAsk = (ask) => answerSync(ask, { result: "x".repeat(2_000_000) });
    expect(() => invokeWorkerSync(worker, "getAll", {})).toThrow(
      "The task database's answer is too long: 2000013 bytes.",
    );
    fake.onAsk = (ask) => answerSync(ask, { result: "next" });
    expect(invokeWorkerSync(worker, "step", {})).toBe("next");
  });

  it("gives each of two calls in a row its own answer", () => {
    const { fake, worker } = fakeWorker();
    const answers = ["a long first answer".repeat(1000), "short"];
    fake.onAsk = (ask) => answerSync(ask, { result: answers.shift() });
    const long = invokeWorkerSync(worker, "getAll", {});
    const short = invokeWorkerSync(worker, "step", {});
    expect(long).toBe("a long first answer".repeat(1000));
    expect(short).toBe("short");
  });

  it("answers while an asynchronous call still waits for its answer", async () => {
    const { fake, worker } = fakeWorker();
    const waiting = invokeWorkerAsync(worker, "open", {});
    const [open] = fake.asks;
    fake.onAsk = (ask) => answerSync(ask, { result: "sync" });
    expect(invokeWorkerSync(worker, "exec", {})).toBe("sync");
    fake.answer({ id: open.id, result: "async" });
    await expect(waiting).resolves.toBe("async");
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
