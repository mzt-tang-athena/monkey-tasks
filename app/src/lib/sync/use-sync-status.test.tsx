import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SyncStatus } from "./state";

const world = vi.hoisted(() => ({
  busy: false,
  ready: Promise.resolve(),
  reads: 0,
  unreadable: null as Error | null,
  listeners: new Set<() => void>(),
}));

vi.mock("@/lib/task-db/open", () => ({
  prepareTaskDb: () => world.ready,
  taskDbIsBusy: () => world.busy,
}));

vi.mock("./task-sync", () => ({
  taskSync: () => ({
    status: () => {
      world.reads++;
      if (world.unreadable !== null) {
        throw world.unreadable;
      }
      return { configured: true, unsent: world.reads } as unknown as SyncStatus;
    },
    subscribe: (listener: () => void) => {
      world.listeners.add(listener);
      return () => world.listeners.delete(listener);
    },
  }),
}));

import { STORAGE_FULL } from "./engine";
import { useSyncStatus } from "./use-sync-status";

function startLanding() {
  world.busy = true;
  let finish: () => void = () => undefined;
  world.ready = new Promise<void>((resolve) => (finish = resolve));
  return () =>
    act(async () => {
      world.busy = false;
      finish();
      await world.ready;
    });
}

beforeEach(() => {
  vi.useFakeTimers();
  world.busy = false;
  world.ready = Promise.resolve();
  world.reads = 0;
  world.unreadable = null;
  world.listeners.clear();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("the sync status of a database that is too full to read", () => {
  it("says so in plain words, and shows the status once there is room", async () => {
    const { result } = renderHook(() => useSyncStatus());
    await act(() => vi.advanceTimersByTimeAsync(0));
    world.unreadable = new Error("Error code 13: database or disk is full");
    await act(() => vi.advanceTimersByTimeAsync(10_000));
    expect(result.current.unavailable).toBe(STORAGE_FULL);
    world.unreadable = null;
    await act(() => vi.advanceTimersByTimeAsync(10_000));
    expect(result.current.unavailable).toBeNull();
    expect(result.current.status?.unsent).toBe(world.reads);
  });
});

describe("the sync status while a pull lands", () => {
  it("reads nothing until the pull has landed, then shows it", async () => {
    const landed = startLanding();
    const { result } = renderHook(() => useSyncStatus());
    await act(() => vi.advanceTimersByTimeAsync(25_000));
    expect(world.reads).toBe(0);
    expect(result.current.status).toBeNull();
    await landed();
    expect(result.current.status?.unsent).toBe(world.reads);
    expect(world.reads).toBeGreaterThan(0);
  });

  it("keeps the last status on screen when a refresh has to wait", async () => {
    const { result } = renderHook(() => useSyncStatus());
    await act(() => vi.advanceTimersByTimeAsync(0));
    const shown = result.current.status;
    const reads = world.reads;
    const landed = startLanding();
    await act(() => vi.advanceTimersByTimeAsync(10_000));
    expect(world.reads).toBe(reads);
    expect(result.current.status).toBe(shown);
    await landed();
    expect(world.reads).toBeGreaterThan(reads);
  });

  it("reads nothing once the screen is gone", async () => {
    const landed = startLanding();
    const { unmount } = renderHook(() => useSyncStatus());
    unmount();
    await landed();
    expect(world.reads).toBe(0);
  });
});
