import { describe, expect, it } from "vitest";
import { askMessage } from "@/features/journal/lib/labels";

describe("the question about a change the note may have moved past", () => {
  it("names the line, and the day when it is not today", () => {
    expect(askMessage("oat milk")).toBe('Note may have changed. Retry saves "oat milk".');
    expect(askMessage("oat milk", 0, "2026-12-25")).toBe(
      'Note may have changed. Retry saves "oat milk" for Friday 25.',
    );
  });

  it("cuts a long line to the room the rest of the question leaves", () => {
    const line = "Buy the long list of things for a trip";
    expect(askMessage(line)).toBe(
      'Note may have changed. Retry saves "Buy the long list of things...".',
    );
    expect(askMessage(line, 2, "2026-12-30")).toBe(
      'Note may have changed. Retry saves "Buy the..." for Wednesday 30 and 2 more.',
    );
  });
});
