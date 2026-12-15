import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Clock, Db } from "@monkey-tasks/schemas";

const world = vi.hoisted(() => ({
  config: null as { url: string; token: string } | null,
  listeners: new Set<() => void>(),
  appState: new Set<(state: string) => void>(),
  opened: 0,
  db: null as unknown,
  fetch: vi.fn(),
}));

vi.mock("react-native", async (original) => ({
  ...(await original<typeof import("react-native")>()),
  Platform: { OS: "android" },
  AppState: {
    addEventListener: (_event: string, listener: (state: string) => void) => {
      world.appState.add(listener);
      return { remove: () => world.appState.delete(listener) };
    },
  },
}));

vi.mock("@/lib/task-db/open", () => ({
  openTaskDb: () => {
    world.opened++;
    return world.db as Db;
  },
  openTaskClock: () => ({ node: "phone-aaaaaaaa", offset: 0 }) as unknown as Clock,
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
  world.config = null;
  world.listeners.clear();
  world.appState.clear();
  world.opened = 0;
  world.db = emptyDb;
  world.fetch.mockReset();
  vi.stubGlobal("fetch", world.fetch);
});

describe("startTaskSync", () => {
  it("opens no database until a server is saved or a write happens", () => {
    const stop = startTaskSync();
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

  it("keeps a commit from creating the service while the database opens", () => {
    world.config = { url: "http://athena.test", token: "t".repeat(40) };
    const stop = startTaskSync();
    expect(() => commit()).not.toThrow();
    stop();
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
