import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";

const platform = vi.hoisted(() => ({ os: "android" }));
vi.mock("react-native", () => ({
  Platform: {
    get OS() {
      return platform.os;
    },
  },
}));
vi.mock("expo-file-system", async () => {
  const { sharedFakeAppFiles } = await import("@/testing/fake-app-files");
  return {
    Directory: sharedFakeAppFiles.Directory,
    File: sharedFakeAppFiles.File,
    Paths: { document: sharedFakeAppFiles.document },
  };
});

import { deleteJson, listJson, readJson, writeJson } from "./json-store";
import { readBreadcrumbs, resetBreadcrumbs } from "@/lib/breadcrumbs";
import { sharedFakeAppFiles } from "@/testing/fake-app-files";

const FILE = "monkey-tasks-test-store.json";
const WEB_KEY = "monkey-tasks.test-store";
const TARGET = `file:///documents/${FILE}`;
const TEMP = `${TARGET}.tmp`;

beforeEach(() => {
  sharedFakeAppFiles.reset();
  resetBreadcrumbs();
  platform.os = "android";
});

afterEach(() => {
  platform.os = "android";
  vi.unstubAllGlobals();
});

describe("a store written twice", () => {
  it("leaves the same one file", () => {
    expect(writeJson(FILE, WEB_KEY, { at: 1 })).toBe(true);
    expect(writeJson(FILE, WEB_KEY, { at: 1 })).toBe(true);

    expect(sharedFakeAppFiles.files.get(TARGET)).toBe('{"at":1}');
    expect(sharedFakeAppFiles.files.size).toBe(1);
    expect(readJson(FILE, WEB_KEY)).toEqual({ at: 1 });

    expect(sharedFakeAppFiles.writes).not.toContain(TARGET);
    expect(sharedFakeAppFiles.moves).toHaveLength(2);
  });
});

describe("a torn store", () => {
  it("keeps the last whole state when a write stops half way", () => {
    writeJson(FILE, WEB_KEY, { n: 1 });

    sharedFakeAppFiles.tearNextWrite();
    expect(writeJson(FILE, WEB_KEY, { n: 2 })).toBe(false);

    expect(readJson(FILE, WEB_KEY)).toEqual({ n: 1 });
    expect(sharedFakeAppFiles.files.get(TARGET)).toBe('{"n":1}');
  });

  it("finds a whole temporary file when the target is missing", () => {
    sharedFakeAppFiles.files.set(TEMP, '{"n":2}');

    expect(readJson(FILE, WEB_KEY)).toEqual({ n: 2 });
  });

  it("drops a temporary file that does not parse", () => {
    sharedFakeAppFiles.files.set(TEMP, '{"n":');

    expect(readJson(FILE, WEB_KEY)).toBeUndefined();
  });

  it("drops a target that does not parse", () => {
    sharedFakeAppFiles.files.set(TARGET, '{"n":');

    expect(readJson(FILE, WEB_KEY)).toBeUndefined();
  });

  it("drops a torn temporary file that has no target", () => {
    sharedFakeAppFiles.files.set(TEMP, '{"n":');

    expect(readJson(FILE, WEB_KEY)).toBeUndefined();
    expect(sharedFakeAppFiles.files.has(TEMP)).toBe(false);
  });

  it("keeps two keys in two files", () => {
    expect(writeJson(FILE, WEB_KEY, { n: 1 })).toBe(true);
    expect(writeJson("monkey-tasks-test-other.json", "monkey-tasks.other", { n: 2 })).toBe(true);

    expect(readJson(FILE, WEB_KEY)).toEqual({ n: 1 });
    expect(readJson("monkey-tasks-test-other.json", "monkey-tasks.other")).toEqual({ n: 2 });
  });
});

describe("a kill in a write", () => {
  type Step = {
    where: string;
    kill: () => void;
    state: unknown;
  };

  const steps: Step[] = [
    {
      where: "before the temporary file takes a byte",
      kill: () => sharedFakeAppFiles.failWrites(),
      state: { n: 1 },
    },
    {
      where: "half way through the temporary file",
      kill: () => sharedFakeAppFiles.tearNextWrite(),
      state: { n: 1 },
    },
    {
      where: "after the temporary file, before the move",
      kill: () => sharedFakeAppFiles.killBeforeMove(),
      state: { n: 1 },
    },
    {
      where: "inside the move, after the target goes",
      kill: () => sharedFakeAppFiles.killDuringMove(),
      state: { n: 2 },
    },
  ];

  for (const step of steps) {
    it(`keeps a whole state when the app dies ${step.where}`, () => {
      writeJson(FILE, WEB_KEY, { n: 1 });

      step.kill();
      expect(writeJson(FILE, WEB_KEY, { n: 2 })).toBe(false);

      expect(readJson(FILE, WEB_KEY)).toEqual(step.state);
    });
  }

  it("keeps the new state when the app dies after the move", () => {
    writeJson(FILE, WEB_KEY, { n: 1 });
    expect(writeJson(FILE, WEB_KEY, { n: 2 })).toBe(true);

    expect(readJson(FILE, WEB_KEY)).toEqual({ n: 2 });
    expect(sharedFakeAppFiles.files.has(TEMP)).toBe(false);
  });

  it("keeps the state through a kill in the move and a torn next write", () => {
    writeJson(FILE, WEB_KEY, { n: 1 });
    sharedFakeAppFiles.killDuringMove();
    expect(writeJson(FILE, WEB_KEY, { n: 2 })).toBe(false);
    expect(sharedFakeAppFiles.files.has(TARGET)).toBe(false);

    expect(readJson(FILE, WEB_KEY)).toEqual({ n: 2 });
    expect(sharedFakeAppFiles.files.get(TARGET)).toBe('{"n":2}');
    expect(sharedFakeAppFiles.files.has(TEMP)).toBe(false);

    sharedFakeAppFiles.tearNextWrite();
    expect(writeJson(FILE, WEB_KEY, { n: 3 })).toBe(false);

    expect(readJson(FILE, WEB_KEY)).toEqual({ n: 2 });
  });

  it("writes again after a kill in the move", () => {
    writeJson(FILE, WEB_KEY, { n: 1 });
    sharedFakeAppFiles.killDuringMove();
    expect(writeJson(FILE, WEB_KEY, { n: 2 })).toBe(false);

    expect(writeJson(FILE, WEB_KEY, { n: 3 })).toBe(true);
    expect(readJson(FILE, WEB_KEY)).toEqual({ n: 3 });
    expect(sharedFakeAppFiles.files.size).toBe(1);
  });
});

describe("a store of one file per key", () => {
  const A = "monkey-tasks-test-a.json";
  const B = "monkey-tasks-test-b.json";
  const uri = (name: string) => `file:///documents/${name}`;

  it("lists every key under a prefix, and a lone temporary file", () => {
    expect(writeJson(A, "web.a", { n: 1 })).toBe(true);
    sharedFakeAppFiles.files.set(`${uri(B)}.tmp`, '{"n":2}');
    sharedFakeAppFiles.files.set("file:///documents/other.json", "{}");

    expect(listJson("monkey-tasks-test-").sort()).toEqual([A, B]);
  });

  it("lists one key once when its file and temporary file both exist", () => {
    expect(writeJson(A, "web.a", { n: 1 })).toBe(true);
    sharedFakeAppFiles.files.set(`${uri(A)}.tmp`, '{"n":2}');

    expect(listJson("monkey-tasks-test-")).toEqual([A]);
  });

  it("deletes a key's file and its temporary file", () => {
    expect(writeJson(A, "web.a", { n: 1 })).toBe(true);
    sharedFakeAppFiles.files.set(`${uri(A)}.tmp`, '{"n":');

    deleteJson(A, "web.a");

    expect(sharedFakeAppFiles.files.has(uri(A))).toBe(false);
    expect(sharedFakeAppFiles.files.has(`${uri(A)}.tmp`)).toBe(false);
    expect(readJson(A, "web.a")).toBeUndefined();
  });

  it("never brings back an older value when a kill stops a delete", () => {
    writeJson(A, "web.a", { n: 2 });
    sharedFakeAppFiles.files.set(`${uri(A)}.tmp`, '{"n":1}');
    const kill = vi.spyOn(sharedFakeAppFiles.File.prototype, "delete");
    let deletes = 0;
    kill.mockImplementation(function (this: { uri: string }) {
      deletes += 1;
      if (deletes > 1) {
        throw new Error("killed");
      }
      sharedFakeAppFiles.files.delete(this.uri);
    });
    deleteJson(A, "web.a");
    kill.mockRestore();

    expect(readJson(A, "web.a")).toEqual({ n: 2 });
  });

  it("deletes nothing for a key that has no file", () => {
    expect(writeJson(A, "web.a", { n: 1 })).toBe(true);

    deleteJson(B, "web.b");

    expect(readJson(A, "web.a")).toEqual({ n: 1 });
  });
});

describe("a listing that fails", () => {
  it("returns no keys and leaves a breadcrumb", () => {
    sharedFakeAppFiles.failNextList();

    expect(listJson("monkey-tasks-test-")).toEqual([]);
    expect(readBreadcrumbs()).toEqual([
      {
        at: expect.any(String),
        kind: "read",
        detail: "store list monkey-tasks-test- failed",
      },
    ]);
  });
});

describe("a web store", () => {
  const storage = {
    values: new Map<string, string>(),
    getItem: (key: string) => storage.values.get(key) ?? null,
    setItem: (key: string, value: string) => {
      storage.values.set(key, value);
    },
    removeItem: (key: string) => {
      storage.values.delete(key);
    },
    clear: () => storage.values.clear(),
  };

  beforeEach(() => {
    platform.os = "web";
    storage.clear();
    vi.stubGlobal("localStorage", storage);
  });

  it("deletes the key and leaves the device files alone", () => {
    storage.setItem(WEB_KEY, '{"n":1}');
    sharedFakeAppFiles.files.set(TARGET, '{"n":1}');

    deleteJson(FILE, WEB_KEY);

    expect(storage.getItem(WEB_KEY)).toBeNull();
    expect(sharedFakeAppFiles.files.get(TARGET)).toBe('{"n":1}');
  });
});
