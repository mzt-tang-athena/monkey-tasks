import { beforeEach, describe, expect, it, vi } from "vitest";

type FakeHandle = {
  execSync: ReturnType<typeof vi.fn>;
  closeSync: ReturnType<typeof vi.fn>;
};

const handles: FakeHandle[] = [];
const failure = { on: true };
const closeFails = { on: false };

vi.mock("expo-sqlite", () => ({
  openDatabaseSync: () => {
    const handle: FakeHandle = {
      execSync: vi.fn(() => {
        if (failure.on) {
          throw new Error("pragma failed");
        }
      }),
      closeSync: vi.fn(() => {
        if (closeFails.on) {
          throw new Error("close failed");
        }
      }),
    };
    handles.push(handle);
    return handle;
  },
}));

vi.mock("@mzt-tang-athena/schemas", async (original) => ({
  ...(await original<typeof import("@mzt-tang-athena/schemas")>()),
  migrate: vi.fn(() => {
    throw new Error("migrate failed");
  }),
}));

describe("openTaskDb", () => {
  beforeEach(() => {
    handles.length = 0;
    failure.on = true;
    closeFails.on = false;
    vi.resetModules();
  });

  it("closes the native handle when the pragmas throw", async () => {
    const { openTaskDb } = await import("./open");
    expect(() => openTaskDb()).toThrow("pragma failed");
    expect(handles).toHaveLength(1);
    expect(handles[0]?.closeSync).toHaveBeenCalledTimes(1);
  });

  it("closes the native handle when the migration throws", async () => {
    failure.on = false;
    const { openTaskDb } = await import("./open");
    expect(() => openTaskDb()).toThrow("migrate failed");
    expect(handles[0]?.closeSync).toHaveBeenCalledTimes(1);
  });

  it("opens a fresh handle on the next call after a failure", async () => {
    const { openTaskDb } = await import("./open");
    expect(() => openTaskDb()).toThrow();
    expect(() => openTaskDb()).toThrow();
    expect(handles).toHaveLength(2);
  });

  it("reports the open failure when the close fails too", async () => {
    closeFails.on = true;
    const { openTaskDb } = await import("./open");
    expect(() => openTaskDb()).toThrow("pragma failed");
  });
});
