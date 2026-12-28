import { readFileSync } from "node:fs";
import { vi } from "vitest";

const WASM = "node_modules/expo-sqlite/web/wa-sqlite/wa-sqlite.wasm";

type Heard = (event: MessageEvent) => void;

export const wasmUrl = () =>
  `data:application/wasm;base64,${readFileSync(WASM).toString("base64")}`;

export class DatabaseWorker extends EventTarget {
  static opened: DatabaseWorker[] = [];

  asked: string[] = [];
  holdLandings = false;
  terminate = vi.fn();
  private held: (() => void)[] = [];
  private script = import("@/lib/task-db/worker").then(() => {
    const heard = self.onmessage as unknown as Heard;
    this.hear = heard;
  });
  private hear: Heard | null = null;

  constructor() {
    super();
    DatabaseWorker.opened.push(this);
  }

  postMessage(data: { type: string }) {
    this.asked.push(data.type);
    const run = () => this.hear?.({ data } as MessageEvent);
    if (this.hear === null) {
      void this.script.then(run);
    } else if (this.holdLandings && data.type === "land") {
      this.held.push(run);
    } else {
      run();
    }
  }

  land() {
    this.held.splice(0).forEach((run) => run());
  }

  say(data: unknown) {
    this.dispatchEvent(Object.assign(new Event("message"), { data }));
  }
}

export class DatabaseLock {
  static asked = 0;
  static holder: Promise<unknown> = Promise.resolve();

  static request(_: string, __: LockOptions, hold: () => Promise<unknown>) {
    DatabaseLock.asked++;
    DatabaseLock.holder = DatabaseLock.holder.then(hold);
    return DatabaseLock.holder;
  }

  static holdUntilLetGo(): () => void {
    let letGo: () => void = () => undefined;
    DatabaseLock.holder = new Promise<void>((resolve) => (letGo = resolve));
    return letGo;
  }
}

export function stubDatabaseWorker() {
  DatabaseLock.asked = 0;
  DatabaseLock.holder = Promise.resolve();
  DatabaseWorker.opened = [];
  vi.stubGlobal("Worker", DatabaseWorker);
  vi.stubGlobal("window", { location: { href: "http://localhost/" } });
  vi.stubGlobal("navigator", { locks: DatabaseLock });
  vi.stubGlobal("self", {
    onmessage: null,
    postMessage: (data: unknown) =>
      queueMicrotask(() => DatabaseWorker.opened.at(-1)?.say(data)),
  });
}
