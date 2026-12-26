import { describe, expect, it } from "vitest";
import { askMessage } from "@/features/journal/lib/labels";

describe("the question about a change the note may have moved past", () => {
  it("names the line, and the day when it is not today", () => {
    expect(askMessage("oat milk")).toBe('Your note may have changed. Retry saves "oat milk" anyway.');
    expect(askMessage("oat milk", 0, "2026-12-25")).toBe(
      'Your note may have changed. Retry saves "oat milk" for Friday 25 anyway.',
    );
  });

  it("cuts a long line and counts the other lines that wait", () => {
    expect(askMessage("a".repeat(60), 2)).toBe(
      `Your note may have changed. Retry saves "${"a".repeat(20)}..." and 2 more anyway.`,
    );
  });
});
