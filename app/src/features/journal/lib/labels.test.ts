import { describe, expect, it } from "vitest";
import { askMessage, undeletedMessage } from "@/features/journal/lib/labels";

describe("the question about a change the note may have moved past", () => {
  it("names the line, and the day when it is not today", () => {
    expect(askMessage("oat milk").message).toBe('Note may have changed. Retry saves "oat milk".');
    expect(askMessage("oat milk", 0, "2026-12-25").message).toBe(
      'Note may have changed. Retry saves "oat milk" for Friday 25.',
    );
  });

  it("holds a long line whole and quotes it, so the screen cuts only that part", () => {
    const line = "Buy the long list of things for a trip";
    const { message, quotes } = askMessage(line, 2, "2026-12-30");
    expect(message).toBe(
      `Note may have changed. Retry saves "${line}" for Wednesday 30 and 2 more.`,
    );
    expect(quotes).toEqual([`"${line}"`]);
    expect(askMessage(line).quotes).toEqual([`"${line}".`]);
  });
});

describe("the message about a line the app could not delete", () => {
  it("names the line, its day and how many others wait", () => {
    expect(undeletedMessage("milk")).toEqual({
      message: 'Your note changed in another app. It still holds "milk". Delete it by hand.',
      quotes: ['"milk".'],
    });
    expect(undeletedMessage("milk", 1, "2026-12-25").message).toBe(
      'Your note for Friday 25 changed in another app. It still holds "milk". Delete it by hand. 1 more waits.',
    );
    expect(undeletedMessage("milk", 2).message).toContain("2 more wait.");
  });
});
