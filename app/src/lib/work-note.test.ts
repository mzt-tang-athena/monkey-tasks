import { describe, expect, it } from "vitest";
import { parseWorkNote } from "./work-note";

const quest = [
  "---",
  'kind: "[[quests]]"',
  "created: 2026-10-20",
  "due: 2026-10-28",
  "---",
  "",
  "Figure drawing.",
  "",
].join("\n");

const series = [
  "---",
  'kind: "[[series]]"',
  "created: 2026-10-20",
  'makes: "[[tasks]]"',
  "recurrence: FREQ=WEEKLY",
  "---",
  "",
  "Reading, every week.",
  "",
].join("\n");

describe("parseWorkNote", () => {
  it("parses a quest and keeps no row data for it", () => {
    const parsed = parseWorkNote("Draw.md", quest);

    expect(parsed.kind).toBe("quests");
    expect(parsed.errors).toBeNull();
    expect(parsed.data).toBeNull();
  });

  it("parses a series and keeps no row data for it", () => {
    const parsed = parseWorkNote("Reading.md", series);

    expect(parsed.kind).toBe("series");
    expect(parsed.errors).toBeNull();
    expect(parsed.data).toBeNull();
  });

  it("keeps a task as owed work", () => {
    const parsed = parseWorkNote(
      "Call.md",
      '---\nkind: "[[tasks]]"\ncreated: 2026-10-20\n---\n',
    );

    expect(parsed.kind).toBe("tasks");
    expect(parsed.data?.kind).toBe("[[tasks]]");
  });
});
