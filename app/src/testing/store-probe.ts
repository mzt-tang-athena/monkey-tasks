import type { StoreHooks } from "@/stores/tasks/db-store";
import type { TaskStore } from "@/stores/tasks/task-store";

type GuardOp = Parameters<StoreHooks["guard"]>[0];

export type WriteMethod =
  | "tick"
  | "patch"
  | "reorder"
  | "create"
  | "placeOccurrence"
  | "saveEdit"
  | "remove"
  | "restore"
  | "clearCompleted"
  | "press";

const WRITE_METHODS: readonly WriteMethod[] = [
  "tick",
  "patch",
  "reorder",
  "create",
  "placeOccurrence",
  "saveEdit",
  "remove",
  "restore",
  "clearCompleted",
  "press",
];

type Fault = {
  op: GuardOp;
  message: string;
  name: string | undefined;
  once: boolean;
};

export type StoreProbe = {
  hooks: StoreHooks;
  wrap(inner: TaskStore): TaskStore;
  loads(): number;
  writes(): number;
  holdWrites(count?: number): void;
  release(): void;
  gateNextLoad(): () => void;
  failNextLoad(message: string): void;
  failNext(op: GuardOp, message: string, name?: string): void;
  failEvery(op: GuardOp, message: string): void;
  rejectNext(method: WriteMethod, message: string): void;
  heal(): void;
  reset(): void;
  finish(): void;
};

export function storeProbe(): StoreProbe {
  let loads = 0;
  let writes = 0;
  let holds = 0;
  let loadFailure: string | null = null;
  let faults: Fault[] = [];
  const rejections = new Map<WriteMethod, string>();
  const held: (() => void)[] = [];
  const gates: Promise<void>[] = [];
  const opened: (() => void)[] = [];

  const hooks: StoreHooks = {
    delay: () => Promise.resolve(),
    guard(op, fileName) {
      const at = faults.findIndex(
        (fault) =>
          fault.op === op && (fault.name === undefined || fault.name === fileName),
      );
      if (at === -1) {
        return;
      }
      const fault = faults[at];
      if (fault.once) {
        faults = faults.filter((_, index) => index !== at);
      }
      throw new Error(fault.message);
    },
  };

  return {
    hooks,
    wrap(inner) {
      const wrapped: TaskStore = {
        ...inner,
        async load(signal) {
          loads += 1;
          if (loadFailure !== null) {
            const message = loadFailure;
            loadFailure = null;
            throw new Error(message);
          }
          const gate = gates.shift();
          const snapshot = await inner.load(signal);
          if (gate !== undefined) {
            await gate;
            if (signal?.aborted) {
              throw signal.reason;
            }
          }
          return snapshot;
        },
      };
      const stall = async (method: WriteMethod): Promise<void> => {
        writes += 1;
        const message = rejections.get(method);
        if (message !== undefined) {
          rejections.delete(method);
          throw new Error(message);
        }
        if (holds > 0) {
          holds -= 1;
          const gate = Promise.withResolvers<void>();
          held.push(gate.resolve);
          await gate.promise;
        }
      };
      for (const method of WRITE_METHODS) {
        const call = inner[method] as (...args: unknown[]) => Promise<unknown>;
        (wrapped as unknown as Record<string, unknown>)[method] = async (
          ...args: unknown[]
        ) => {
          await stall(method);
          return call(...args);
        };
      }
      return wrapped;
    },
    loads: () => loads,
    writes: () => writes,
    holdWrites(count = 1) {
      holds += count;
    },
    release() {
      held.shift()?.();
    },
    gateNextLoad() {
      const gate = Promise.withResolvers<void>();
      gates.push(gate.promise);
      opened.push(gate.resolve);
      return gate.resolve;
    },
    failNextLoad(message) {
      loadFailure = message;
    },
    failNext(op, message, name) {
      faults = [...faults, { op, message, name, once: true }];
    },
    failEvery(op, message) {
      faults = [...faults, { op, message, name: undefined, once: false }];
    },
    rejectNext(method, message) {
      rejections.set(method, message);
    },
    heal() {
      faults = [];
    },
    reset() {
      loads = 0;
      writes = 0;
      holds = 0;
      loadFailure = null;
      faults = [];
      rejections.clear();
      held.length = 0;
      gates.length = 0;
      opened.length = 0;
    },
    finish() {
      held.splice(0).forEach((resolve) => resolve());
      opened.splice(0).forEach((resolve) => resolve());
    },
  };
}
