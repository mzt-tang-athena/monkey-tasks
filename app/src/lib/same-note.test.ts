import { describe, expect, it } from "vitest";
import { isSameNote, type SeenNote } from "./same-note";
import { parseWorkNote } from "./work-note";

const DAY = "2026-10-20";
const MINUTE = "2026-10-20T09:00";
const SECOND = "2026-10-20T09:00:15";

function note(name: string, created: string, ...lines: string[]): SeenNote {
  const text = ["---", 'kind: "[[tasks]]"', `created: ${created}`, "---", "", ...lines, ""].join("\n");
  const fileName = `${name}.md`;
  return { uri: `Tasks/${fileName}`, text, data: parseWorkNote(fileName, text).data };
}

const titled = (created: string, title: string, ...lines: string[]) =>
  note("Call", `${created}\ntitle: ${title}`, ...lines);

describe("isSameNote", () => {
  const ring = note("Call", DAY, "Ring Mum.", "Ask about Sunday.");

  it.each([
    ["holds the same text", ring, ring],
    ["keeps one of two lines", ring, note("Call", DAY, "Ring Mum.", "Ask about Monday.")],
    ["has its one line rewritten", note("Call", DAY, "Ring Mum."), note("Call", DAY, "Ring Dad.")],
    [
      "has its title and its one line rewritten",
      titled(DAY, "Call", "Ring Mum."),
      titled(DAY, "Call Dad", "Ring Dad."),
    ],
    [
      "names the same minute and keeps its title alone",
      titled(MINUTE, "Call", "Ring Mum.", "Ask about Sunday."),
      titled(MINUTE, "Call", "Ring Dad.", "Ask about Monday."),
    ],
    [
      "names the same second, with every line rewritten",
      note("Call", SECOND, "Ring Mum.", "Ask about Sunday."),
      note("Call", SECOND, "Ring Dad.", "Ask about Monday."),
    ],
  ])("is true for a note that %s", (_what, before, now) => {
    expect(isSameNote(before, now, [])).toBe(true);
  });

  it.each([
    ["names another day", note("Call", "2026-10-21", "Ring Mum.", "Ask about Sunday.")],
    ["keeps none of two lines on the same day", note("Call", DAY, "Plumber.", "Kitchen tap.")],
  ])("is false for a note that %s", (_what, now) => {
    expect(isSameNote(ring, now, [])).toBe(false);
  });

  it("is false for a note of the same day that keeps the title alone", () => {
    const before = titled(DAY, "Call", "Ring Mum.", "Ask about Sunday.");

    expect(isSameNote(before, titled(DAY, "Call", "Plumber.", "Kitchen tap."), [])).toBe(false);
  });

  it("is false when a newcomer of that day keeps as many of the lines", () => {
    const now = note("Call", DAY, "Ring Mum.", "Kitchen tap.");

    expect(isSameNote(ring, now, [note("Call Mum", DAY, "Ring Mum.", "Ask about Sunday.")])).toBe(false);
    expect(isSameNote(ring, now, [note("Milk", DAY, "Oat.")])).toBe(true);
    expect(isSameNote(ring, now, [note("Milk", "2026-10-21", "Ring Mum.", "Ask about Sunday.")])).toBe(true);
  });
});
