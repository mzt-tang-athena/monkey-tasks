import { describe, expect, it } from "vitest";
import {
  askMessage,
  checkMessage,
  foldWords,
  undeletedMessage,
} from "@/features/journal/lib/labels";

describe("a folded Done today", () => {
  it("counts its tasks, and says task for one", () => {
    const row = { id: "a", name: "Water the fern", time: null };
    expect(foldWords([row]).name).toBe("Done today 1 task");
    expect(foldWords([row, row]).name).toBe("Done today 2 tasks");
  });
});

describe("the question about a change the note may have moved past", () => {
  it("names the line, and the day when it is not today", () => {
    expect(askMessage("oat milk").message).toBe('Note may have changed. Retry saves "oat milk".');
    expect(askMessage("oat milk", 0, "2026-12-25").message).toBe(
      'Note may have changed. Retry saves "oat milk" for Friday 25.',
    );
  });

  it("holds a long line whole and quotes it, so the screen cuts only that part", () => {
    const line = "Buy the long list of things for a trip";
    const { message, quote } = askMessage(line, 2, "2026-12-30");
    expect(message).toBe(
      `Note may have changed. Retry saves "${line}" for Wednesday 30 and 2 more.`,
    );
    expect(quote).toBe(`"${line}"`);
    expect(askMessage(line).quote).toBe(`"${line}".`);
  });
});

describe("the message about a line the app could not delete", () => {
  it("names the line, its day and how many others wait", () => {
    expect(undeletedMessage("milk")).toEqual({
      message: 'Your note changed in another app. It still holds "milk". Delete it by hand.',
      quote: '"milk".',
    });
    expect(undeletedMessage("milk", 1, "2026-12-25").message).toBe(
      'Your note for Friday 25 changed in another app. It still holds "milk". Delete it by hand. 1 more waits.',
    );
    expect(undeletedMessage("milk", 2).message).toContain("2 more wait.");
  });
});

describe("the message about a line in a block that changed", () => {
  it("names the line, how many others went with it, its time and its day", () => {
    expect(checkMessage(["milk"], "9:00")).toEqual({
      message: 'Your note changed, so check "milk" at 9:00.',
      quote: '"milk"',
    });
    expect(checkMessage(["milk", "tea", "jam"], "9:00", "2026-12-25").message).toBe(
      'Your note for Friday 25 changed, so check "milk" and 2 more at 9:00.',
    );
  });
});
