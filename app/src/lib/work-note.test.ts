import { describe, expect, it } from "vitest";
import { healDeedKind, parseWorkNote } from "./work-note";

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
  it("parses a quest and keeps its row data", () => {
    const parsed = parseWorkNote("Draw.md", quest);

    expect(parsed.kind).toBe("quests");
    expect(parsed.errors).toBeNull();
    expect(parsed.data?.kind).toBe("[[quests]]");
  });

  it("parses a series and keeps its row data", () => {
    const parsed = parseWorkNote("Reading.md", series);

    expect(parsed.kind).toBe("series");
    expect(parsed.errors).toBeNull();
    expect(parsed.data?.kind).toBe("[[series]]");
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

const legacy = [
  "---",
  'kind: "[[tasks]]"',
  'status: "[[active]]"',
  "created: 2026-09-12",
  'parent deed: "[[Garden]]"',
  "---",
  "",
  "Water the beds.",
  "",
].join("\n");

describe("healDeedKind", () => {
  it("puts the deed kind back and changes no other line", () => {
    const healed = healDeedKind(legacy);

    expect(healed).toBe(
      legacy.replace('kind: "[[tasks]]"', 'kind: "[[deeds]]"'),
    );
  });

  it("reads the bare kind form too", () => {
    const bare = legacy.replace('kind: "[[tasks]]"', "kind: tasks");

    expect(healDeedKind(bare)).toBe(
      legacy.replace('kind: "[[tasks]]"', 'kind: "[[deeds]]"'),
    );
  });

  it("heals by the shape, not the folder, so a moved deed still reads", () => {
    // A deed the 1.4 app rewrote in Deeds/ and the move then carried
    // into Dock/. The note says task kind and holds a status.
    expect(healDeedKind(legacy)).toContain('kind: "[[deeds]]"');
  });

  it("leaves a deed, a task with no status, and a quest alone", () => {
    const deed = legacy.replace("tasks", "deeds");
    expect(healDeedKind(deed)).toBe(deed);
    const noStatus = legacy.replace('status: "[[active]]"\n', "");
    expect(healDeedKind(noStatus)).toBe(noStatus);
    const questText = '---\nkind: "[[quests]]"\ncreated: 2026-10-20\n---\n';
    expect(healDeedKind(questText)).toBe(questText);
  });
});
