import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  ANSWER_LIMIT_MS,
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

  it("takes an answer that lands just before the limit", () => {
    const { fake, worker } = fakeWorker();
    let now = 0;
    vi.spyOn(performance, "now").mockImplementation(() => {
      const [asked] = fake.asks;
      if (asked) {
        now += ANSWER_LIMIT_MS / 10;
      }
      if (now === ANSWER_LIMIT_MS) {
        answerSync(asked, { result: "late" });
      }
      return now;
    });
    expect(invokeWorkerSync(worker, "exec", {})).toBe("late");
  });

  it("says so when the worker stops answering", () => {
    let now = 0;
    vi.spyOn(performance, "now").mockImplementation(() => (now += 1000));
    expect(() => invokeWorkerSync(fakeWorker().worker, "exec", {})).toThrow(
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
});

describe("the wait this file replaces", () => {
  it("still counts pauses in the installed expo-sqlite", () => {
    const source = readFileSync(
      "node_modules/expo-sqlite/web/WorkerChannel.ts",
      "utf8",
    );
    expect(
      source,
      "expo-sqlite now waits by the clock. Drop invokeWorkerSync from worker-channel.ts and import theirs.",
    ).toContain("if (i > 1_000_000)");
  });
});
