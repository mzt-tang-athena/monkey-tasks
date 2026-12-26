import { describe, expect, it } from "vitest";
import { askMessage } from "@/features/journal/lib/labels";

describe("the question about a change the note may have moved past", () => {
  it("names each change, and the day when it is not today", () => {
    expect(
      askMessage([
        { verb: "deleted", line: "milk", day: "2026-12-25" },
        { verb: "wrote", line: "oat milk" },
      ]),
    ).toBe(
      'Your note may have changed since you deleted "milk" on Friday 25 and wrote "oat milk". Retry saves that to the new version.',
    );
  });

  it("cuts a long line and says when another line waits", () => {
    expect(askMessage([{ verb: "wrote", line: "a".repeat(60) }], true)).toBe(
      `Your note may have changed since you wrote "${"a".repeat(40)}...". Retry saves that to the new version. Another line also waits.`,
    );
  });
});
