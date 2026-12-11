import { beforeEach, describe, expect, it, vi } from "vitest";

// A press is claimed in a file so a repeat of it does nothing. Android
// can hand one press to two places, so a lost claim would run it twice.

vi.mock("react-native", () => ({ Platform: { OS: "android" } }));
vi.mock("expo-file-system", async () => {
  const { sharedFakeAppFiles } = await import("@/testing/fake-app-files");
  return {
    File: sharedFakeAppFiles.File,
    Paths: { document: sharedFakeAppFiles.document },
  };
});

import { claimPress, releasePress } from "./handled";
import { sharedFakeAppFiles } from "@/testing/fake-app-files";

const NOW = new Date("2026-11-16T09:00:00.000Z").getTime();

beforeEach(() => {
  sharedFakeAppFiles.reset();
});

describe("claimPress", () => {
  it("claims a press once", () => {
    expect(claimPress("a|done", NOW)).toBe(true);
    expect(claimPress("a|done", NOW)).toBe(false);
  });

  it("gives a claim back so the press can run again", () => {
    claimPress("a|done", NOW);

    releasePress("a|done", NOW);

    expect(claimPress("a|done", NOW)).toBe(true);
  });

  it("forgets a claim older than six hours", () => {
    claimPress("a|done", NOW);

    expect(claimPress("a|done", NOW + 6 * 60 * 60_000 + 1)).toBe(true);
  });

  it("keeps its claims when a later write is torn", () => {
    claimPress("a|done", NOW);

    sharedFakeAppFiles.tearNextWrite();
    claimPress("b|done", NOW);

    expect(claimPress("a|done", NOW)).toBe(false);
  });
});
