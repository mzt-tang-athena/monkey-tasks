import { beforeEach, describe, expect, it, vi } from "vitest";

// The alert stores keep one small JSON value each, in the app's own
// folder. A kill can land anywhere in a write, so the file must never
// hold a half-written value. These tests drive the file API the way
// Android app storage behaves, with the target and a temporary file.

vi.mock("react-native", () => ({ Platform: { OS: "android" } }));
vi.mock("expo-file-system", async () => {
  const { sharedFakeAppFiles } = await import("@/testing/fake-app-files");
  return {
    File: sharedFakeAppFiles.File,
    Paths: { document: sharedFakeAppFiles.document },
  };
});

import { readJson, writeJson } from "./json-store";
import { sharedFakeAppFiles } from "@/testing/fake-app-files";

const FILE = "monkey-tasks-test-store.json";
const WEB_KEY = "monkey-tasks.test-store";
const TARGET = `file:///documents/${FILE}`;

beforeEach(() => {
  sharedFakeAppFiles.reset();
});

describe("a store written twice", () => {
  it("leaves the same one file", () => {
    expect(writeJson(FILE, WEB_KEY, { at: 1 })).toBe(true);
    expect(writeJson(FILE, WEB_KEY, { at: 1 })).toBe(true);

    expect(sharedFakeAppFiles.files.get(TARGET)).toBe('{"at":1}');
    expect(sharedFakeAppFiles.files.size).toBe(1);
    expect(readJson(FILE, WEB_KEY)).toEqual({ at: 1 });

    // The target arrives by a rename, so no write ever truncates it.
    expect(sharedFakeAppFiles.writes).not.toContain(TARGET);
    expect(sharedFakeAppFiles.moves).toHaveLength(2);
  });
});
