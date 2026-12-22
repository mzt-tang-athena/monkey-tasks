import { beforeEach, describe, expect, it, vi } from "vitest";

type FakeHandle = {
  execSync: ReturnType<typeof vi.fn>;
  closeAsync: ReturnType<typeof vi.fn>;
};

const handles: FakeHandle[] = [];
const world = { opens: 0, openFails: false, openError: "worker would not start", execFails: false, pause: null as Promise<void> | null };

vi.mock("expo-sqlite", () => ({
  openDatabaseAsync: async () => {
    world.opens++;
    await world.pause;
    if (world.openFails) {
      throw new Error(world.openError);
    }
    const handle: FakeHandle = {
      execSync: vi.fn(() => {
        if (world.execFails) {
          throw new Error("pragma failed");
        }
      }),
      closeAsync: vi.fn(async () => undefined),
    };
    handles.push(handle);
    return handle;
  },
}));

vi.mock("@mzt-tang-athena/schemas", async (original) => ({
  ...(await original<typeof import("@mzt-tang-athena/schemas")>()),
  migrate: vi.fn(),
}));

beforeEach(() => {
  handles.length = 0;
  world.opens = 0;
  world.openFails = false;
  world.openError = "worker would not start";
  world.execFails = false;
  world.pause = null;
  vi.resetModules();
  vi.stubGlobal("crossOriginIsolated", true);
});

describe("the browser's task database", () => {
  it("refuses a page that is not cross-origin isolated, and says why", async () => {
    vi.stubGlobal("crossOriginIsolated", false);
    const { prepareTaskDb, NOT_ISOLATED } = await import("./open.web");
    await expect(prepareTaskDb()).rejects.toThrow(NOT_ISOLATED);
    expect(world.opens).toBe(0);
  });

  it("is not open for a synchronous caller until prepared", async () => {
    const { openTaskDb, prepareTaskDb } = await import("./open.web");
    expect(() => openTaskDb()).toThrow("still opening");
    await prepareTaskDb();
    expect(() => openTaskDb()).not.toThrow();
  });

  it("opens once however many callers wait", async () => {
    let release: () => void = () => undefined;
    world.pause = new Promise<void>((resolve) => (release = resolve));
    const { prepareTaskDb } = await import("./open.web");
    const first = prepareTaskDb();
    const second = prepareTaskDb();
    release();
    await Promise.all([first, second]);
    await prepareTaskDb();
    expect(world.opens).toBe(1);
  });

  it("closes the handle when the pragmas throw, and opens again later", async () => {
    world.execFails = true;
    const { prepareTaskDb } = await import("./open.web");
    await expect(prepareTaskDb()).rejects.toThrow("pragma failed");
    expect(handles[0]?.closeAsync).toHaveBeenCalledTimes(1);
    world.execFails = false;
    await prepareTaskDb();
    expect(world.opens).toBe(2);
  });

  it("says so when another tab holds the file", async () => {
    world.openFails = true;
    world.openError = "Failed to execute 'createSyncAccessHandle': Access Handles cannot be created";
    const { prepareTaskDb, OPEN_ELSEWHERE } = await import("./open.web");
    await expect(prepareTaskDb()).rejects.toThrow(OPEN_ELSEWHERE);
  });

  it("opens again after the worker failed to start", async () => {
    world.openFails = true;
    const { prepareTaskDb } = await import("./open.web");
    await expect(prepareTaskDb()).rejects.toThrow("worker would not start");
    world.openFails = false;
    await expect(prepareTaskDb()).resolves.toBeUndefined();
  });
});
