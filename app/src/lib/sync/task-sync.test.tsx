import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Clock, Db } from "@mzt-tang-athena/schemas";

const world = vi.hoisted(() => ({
  config: null as { url: string; token: string } | null,
  listeners: new Set<() => void>(),
  appState: new Set<(state: string) => void>(),
  opened: 0,
  clock: (() => null) as () => unknown,
  prepare: (() => Promise.resolve()) as () => Promise<void>,
  db: null as unknown,
  fetch: vi.fn(),
}));

vi.mock("react-native", async (original) => ({
  ...(await original<typeof import("react-native")>()),
  AppState: {
    addEventListener: (_event: string, listener: (state: string) => void) => {
      world.appState.add(listener);
      return { remove: () => world.appState.delete(listener) };
    },
  },
}));

vi.mock("@/lib/task-db/open", () => ({
  landPull: undefined,
  prepareTaskDb: () => world.prepare(),
  openTaskDb: () => {
    world.opened++;
    return world.db as Db;
  },
  openTaskClock: () => world.clock() as Clock,
  onTaskDbCommit: (listener: () => void) => {
    world.listeners.add(listener);
    return () => world.listeners.delete(listener);
  },
}));

vi.mock("./config", () => ({ loadSyncConfig: () => world.config }));

import { pushAfterPress, startTaskSync, taskSync } from "./task-sync";

const emptyDb: Db = {
  run: () => undefined,
  get: <T,>(sql: string) =>
    (sql.includes("COUNT(*)") ? { n: 0 } : undefined) as T | undefined,
  all: <T,>() => [] as T[],
  transaction: (fn) => fn(),
};

function commit() {
  for (const listener of world.listeners) {
    listener();
  }
}

beforeEach(() => {
  world.clock = () => ({ node: "phone-aaaaaaaa", offset: 0 });
  world.config = null;
  world.listeners.clear();
  world.appState.clear();
  world.opened = 0;
  world.prepare = () => Promise.resolve();
  world.db = emptyDb;
  world.fetch.mockReset();
  vi.stubGlobal("fetch", world.fetch);
});

describe("startTaskSync", () => {
  it("opens no database until a server is saved or a write happens", async () => {
    const stop = startTaskSync();
    await vi.waitFor(() => expect(world.listeners.size).toBe(1));
    commit();
    for (const listener of world.appState) {
      listener("active");
    }
    expect(world.opened).toBe(0);
    expect(world.fetch).not.toHaveBeenCalled();
    stop();
    expect(world.listeners.size).toBe(0);
    expect(world.appState.size).toBe(0);
  });

  it("pulls when the app opens and when it returns to the front", async () => {
    world.config = { url: "http://athena.test", token: "t".repeat(40) };
    world.fetch.mockRejectedValue(new TypeError("Network request failed"));
    const stop = startTaskSync();
    await vi.waitFor(() => expect(world.fetch).toHaveBeenCalledTimes(1));
    world.fetch.mockClear();
    for (const listener of world.appState) {
      listener("background");
    }
    expect(world.fetch).not.toHaveBeenCalled();
    for (const listener of world.appState) {
      listener("active");
    }
    await vi.waitFor(() => expect(world.fetch).toHaveBeenCalledTimes(1));
    stop();
  });

  it("keeps a commit from creating the service while the database opens", async () => {
    world.config = { url: "http://athena.test", token: "t".repeat(40) };
    const stop = startTaskSync();
    await vi.waitFor(() => expect(world.listeners.size).toBe(1));
    expect(() => commit()).not.toThrow();
    stop();
  });

  it("wires nothing until the browser's database is open", async () => {
    let open: () => void = () => undefined;
    world.prepare = () => new Promise<void>((resolve) => (open = resolve));
    const stop = startTaskSync();
    await Promise.resolve();
    expect(world.listeners.size).toBe(0);
    expect(world.appState.size).toBe(0);
    open();
    await vi.waitFor(() => expect(world.listeners.size).toBe(1));
    expect(world.appState.size).toBe(1);
    stop();
    expect(world.listeners.size).toBe(0);
  });

  it("wires nothing when stopped before the database opens", async () => {
    let open: () => void = () => undefined;
    world.prepare = () => new Promise<void>((resolve) => (open = resolve));
    const stop = startTaskSync();
    stop();
    open();
    await Promise.resolve();
    await Promise.resolve();
    expect(world.listeners.size).toBe(0);
    expect(world.appState.size).toBe(0);
  });

  it("wires nothing and never throws when the page cannot open it", async () => {
    world.prepare = () => Promise.reject(new Error("The page is not secure"));
    const stop = startTaskSync();
    await Promise.resolve();
    await Promise.resolve();
    expect(world.listeners.size).toBe(0);
    expect(() => stop()).not.toThrow();
  });
});

describe("a sync whose clock cannot be read", () => {
  it("fails with the reason instead of throwing", async () => {
    world.config = { url: "http://athena.test", token: "t".repeat(40) };
    world.clock = () => {
      throw new Error("The task database stopped answering");
    };
    await expect(taskSync().sync()).resolves.toEqual({
      kind: "failed",
      error: "The task database stopped answering",
    });
    expect(world.fetch).not.toHaveBeenCalled();
  });
});

describe("pushAfterPress", () => {
  it("does nothing without a saved server", async () => {
    await pushAfterPress();
    expect(world.fetch).not.toHaveBeenCalled();
  });

  it("never throws when the network is down", async () => {
    world.config = { url: "http://athena.test", token: "t".repeat(40) };
    world.fetch.mockRejectedValue(new TypeError("Network request failed"));
    taskSync().noteWrite();
    await expect(pushAfterPress()).resolves.toBeUndefined();
  });
});
