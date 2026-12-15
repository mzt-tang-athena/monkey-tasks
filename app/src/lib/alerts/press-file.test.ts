import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("react-native", () => ({ Platform: { OS: "android" } }));
vi.mock("expo-file-system", async () => {
  const { sharedFakeAppFiles } = await import("@/testing/fake-app-files");
  return {
    Directory: sharedFakeAppFiles.Directory,
    File: sharedFakeAppFiles.File,
    Paths: { document: sharedFakeAppFiles.document },
  };
});

import {
  PRESS_KEEP_MS,
  forgetPress,
  keepPress,
  sweepPresses,
  markPressLanded,
  pressFileName,
  type Press,
} from "./press-file";
import { sharedFakeAppFiles } from "@/testing/fake-app-files";

const NOW = new Date(2026, 11, 11, 9, 0, 0).getTime();
const HOUR = 60 * 60_000;

function press(overrides: Partial<Press> = {}): Press {
  return {
    taskId: "content://vault/Tasks/Call Mum.md",
    base: NOW,
    action: { kind: "done" },
    name: "Call Mum",
    key: "alert:call|done",
    at: NOW,
    ...overrides,
  };
}

function targetOf(entry: Press): string {
  return `file:///documents/${pressFileName(entry.key)}`;
}

beforeEach(() => {
  sharedFakeAppFiles.reset();
});

describe("a press file's name", () => {
  it("is the same for one key, and differs between keys", () => {
    expect(pressFileName("a|done")).toBe(pressFileName("a|done"));
    expect(pressFileName("a|done")).not.toBe(pressFileName("b|done"));
  });

  it("is a plain file name a document provider accepts", () => {
    const name = pressFileName(
      "alert:content%3A%2F%2Fvault%2FTasks%2FCall%20Mum.md:1796984520000|done",
    );

    expect(name).toMatch(/^monkey-tasks-press-[0-9a-f]+\.json$/);
    expect(name.length).toBeLessThan(80);
  });
});

describe("keeping a press", () => {
  it("keeps one press, and a second delivery adds nothing", () => {
    const entry = press();

    expect(keepPress(entry, NOW)).toBe(true);
    expect(keepPress(entry, NOW)).toBe(false);
    expect(sweepPresses(NOW)).toEqual([entry]);
  });

  it("keeps two keys apart", () => {
    const first = press();
    const second = press({ key: "alert:stretch|didnt", name: "Stretch" });

    expect(keepPress(first, NOW)).toBe(true);
    expect(keepPress(second, NOW)).toBe(true);

    expect(sweepPresses(NOW).map((entry) => entry.key).sort()).toEqual([
      first.key,
      second.key,
    ]);
  });

  it("reads back the note, the action, the ring and the press time", () => {
    const entry = press({
      action: { kind: "reschedule", target: "2026-12-11T10:05" },
      base: NOW + HOUR,
      at: NOW - 1,
    });

    keepPress(entry, NOW);

    expect(sweepPresses(NOW)).toEqual([entry]);
  });

  it("keeps a whole temporary file with no target as the press", () => {
    const entry = press();
    sharedFakeAppFiles.files.set(`${targetOf(entry)}.tmp`, JSON.stringify({
      press: entry,
      state: "waiting",
    }));

    expect(sweepPresses(NOW)).toEqual([entry]);
  });

  it("drops a torn temporary file", () => {
    const entry = press();
    const temp = `${targetOf(entry)}.tmp`;
    sharedFakeAppFiles.files.set(temp, '{"press":');

    expect(sweepPresses(NOW)).toEqual([]);
    expect(sharedFakeAppFiles.files.has(temp)).toBe(false);
  });
});

describe("a landed press", () => {
  it("does not run again, and adds nothing when it comes back", () => {
    const entry = press();
    keepPress(entry, NOW);
    markPressLanded(entry, NOW);

    expect(sweepPresses(NOW + HOUR)).toEqual([]);
    expect(keepPress(entry, NOW + HOUR)).toBe(false);
  });

  it("goes six hours after it landed", () => {
    const entry = press();
    keepPress(entry, NOW);
    markPressLanded(entry, NOW);

    expect(sweepPresses(NOW + PRESS_KEEP_MS + 1)).toEqual([]);
    expect(sharedFakeAppFiles.files.has(targetOf(entry))).toBe(false);
  });

  it("lets the same key act again once the six hours pass", () => {
    const entry = press();
    keepPress(entry, NOW);
    markPressLanded(entry, NOW);

    expect(keepPress(entry, NOW + PRESS_KEEP_MS + 1)).toBe(true);
    expect(sweepPresses(NOW + PRESS_KEEP_MS + 1)).toEqual([entry]);
  });

  it("keeps a waiting press as long as it waits, however old", () => {
    const entry = press({ at: NOW - 25 * HOUR });
    keepPress(entry, NOW - 25 * HOUR);

    expect(sweepPresses(NOW)).toEqual([entry]);
  });
});

describe("forgetting a press", () => {
  it("removes the file and the temporary file", () => {
    const entry = press();
    keepPress(entry, NOW);
    sharedFakeAppFiles.files.set(`${targetOf(entry)}.tmp`, '{"press":');

    forgetPress(entry.key);

    expect(sharedFakeAppFiles.files.has(targetOf(entry))).toBe(false);
    expect(sharedFakeAppFiles.files.has(`${targetOf(entry)}.tmp`)).toBe(false);
    expect(sweepPresses(NOW)).toEqual([]);
  });
});

describe("a press record that does not parse as one", () => {
  it("goes, so it cannot run as something else", () => {
    const entry = press();
    sharedFakeAppFiles.files.set(targetOf(entry), JSON.stringify({
      press: { ...entry, action: { kind: "explode" } },
      state: "waiting",
    }));

    expect(sweepPresses(NOW)).toEqual([]);
    expect(sharedFakeAppFiles.files.has(targetOf(entry))).toBe(false);
  });
});
