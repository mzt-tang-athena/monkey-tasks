import { describe, expect, it } from "vitest";
import { draftOf, type EditField, type SeenTask } from "@/lib/task-edit";
import { taskFromText } from "@/stores/tasks/task-notes";
import type { TaskEdit } from "@/types/task";
import { clashOf } from "./clash";
import type { Session } from "./session";

const today = new Date(2026, 9, 26);
const refs = (note: string, link: string) => `\n${note}\n\n## Reference\n\n[[${link}]]\n`;

function noteOf(...lines: string[]) {
  const text = ["---", ...lines, "created: 2026-10-20", "title: Call", "---", "", "Body.", ""].join("\n");
  const name = "Call.md";
  return taskFromText({ id: name, uri: name, fileName: name, name: "Call" }, text)!;
}
const task = noteOf('kind: "[[tasks]]"');
const deed = noteOf('kind: "[[deeds]]"', 'status: "[[active]]"');

function ask(
  typed: Partial<TaskEdit>,
  found: Partial<SeenTask>,
  { base = task, taken = [] }: { base?: typeof task; taken?: EditField[] } = {},
) {
  const session: Session = {
    draft: { ...draftOf(base), ...typed },
    base,
    expected: {},
    taken,
    write: { kind: "failed", reason: "changed", found },
    queued: false,
  };
  return clashOf(session, today);
}

describe("the question of a clash", () => {
  it("is not asked when a write failed with no clash", () => {
    expect(ask({ name: "Call Dad" }, {})).toBeNull();
  });

  it.each<[string, Partial<TaskEdit>, Partial<TaskEdit>, [string, string, string]]>([
    ["a name", { name: "Call Dad" }, { name: "Call Gran" }, ["Name", "Call Dad", "Call Gran"]],
    ["a kind", { kind: "[[quests]]" }, { kind: "[[series]]" }, ["Kind", "Quest", "Evergreen"]],
    ["a status", { status: "[[someday]]" }, { status: "[[backlog]]" }, ["Status", "Someday", "Backlog"]],
    ["no status", { status: "[[someday]]" }, { status: null }, ["Status", "Someday", "No status"]],
    ["a list", { list: "Home" }, { list: "Work" }, ["List", "Home", "Work"]],
    ["no list", { list: "Home" }, { list: null }, ["List", "Home", "Main"]],
    ["a date", { due: "2026-10-27" }, { due: "2026-11-02T09:00" }, ["Due", "Tomorrow", "Mon, 2 Nov 9:00 AM"]],
    ["no date", { due: "2026-10-27" }, { due: null }, ["Due", "Tomorrow", "No date"]],
    [
      "a repeat",
      { recurrence: "FREQ=DAILY" },
      { recurrence: "FREQ=WEEKLY;BYDAY=MO" },
      ["Repeat", "Every day", "Every Monday"],
    ],
    ["no repeat", { recurrence: "FREQ=DAILY" }, { recurrence: null }, ["Repeat", "Every day", "Doesn't repeat"]],
    [
      "reminders",
      { reminders: [] },
      { reminders: ["2026-10-28T10:00", "2026-10-27T08:00"] },
      ["Reminders", "No reminders", "Tomorrow 8:00 AM, Wed, 28 Oct 10:00 AM"],
    ],
    ["an alarm", { alertWeight: "quiet" }, { alertWeight: "harsh" }, ["Alarm", "Off", "On"]],
    ["a note", { body: "\nAsk about Sunday\n" }, { body: "" }, ["Note", "Ask about Sunday", "No note"]],
    [
      "a link",
      { body: refs("Body.", "Phone book") },
      { body: refs("Body.", "Address book") },
      ["Reference", "Phone book", "Address book"],
    ],
    ["no link", { body: refs("Body.", "Phone book") }, { body: "\nBody.\n" }, ["Reference", "Phone book", "No reference"]],
  ])("shows both values of %s", (_what, typed, found, [title, mine, theirs]) => {
    expect(ask(typed, found)).toEqual({
      lines: ["This task changed after you opened it."],
      rows: [{ title, mine, theirs }],
      canKeepMine: true,
    });
  });

  it("shows the note and its links as two rows when both differ", () => {
    const rows = ask({ body: refs("Sunday", "Phone book") }, { body: refs("Monday", "Address book") })?.rows;

    expect(rows?.map(({ title }) => title)).toEqual(["Note", "Reference"]);
  });

  it("says that two notes read the same when only their layout differs", () => {
    const rows = ask({ body: "\nOne\ntwo\n" }, { body: "\nOne\n\n\ntwo\n" })?.rows;

    expect(rows).toEqual([{ title: "Note", mine: "One two", theirs: "One two" }]);
  });

  it("shows each field when more than one clashes", () => {
    const rows = ask(
      { name: "Call Dad", due: "2026-10-27" },
      { name: "Call Gran", due: "2026-10-30" },
    )?.rows;

    expect(rows?.map(({ title }) => title)).toEqual(["Name", "Due"]);
  });
});

describe("the question about a task that closed", () => {
  it("says that it was finished, and quotes no field", () => {
    expect(ask({ name: "Call Dad" }, { end: "done" })).toEqual({
      lines: [
        "This task was finished after you opened it.",
        "Keep mine saves your change. Use theirs drops it. The task stays finished.",
      ],
      rows: [],
      canKeepMine: true,
    });
  });

  it("says that it was dropped", () => {
    expect(ask({ name: "Call Dad" }, { end: "dropped" })?.lines).toEqual([
      "This task was dropped after you opened it.",
      "Keep mine saves your change. Use theirs drops it. The task stays dropped.",
    ]);
  });

  it("says that it is open again", () => {
    const base = noteOf('kind: "[[tasks]]"', "completed: 2026-10-25T10:00");

    expect(ask({ name: "Call Dad" }, { end: "open" }, { base })?.lines).toEqual([
      "This task was closed when you opened it. It is open again now.",
      "Keep mine saves your change. Use theirs drops it. The task stays open.",
    ]);
  });

  it("still shows a name that changed there too", () => {
    expect(ask({ name: "Call Dad" }, { name: "Call Gran", end: "done" })?.rows).toEqual([
      { title: "Name", mine: "Call Dad", theirs: "Call Gran" },
    ]);
  });

  it("offers no Keep mine for a status alone", () => {
    const typed: Partial<TaskEdit> = { status: "[[someday]]" };

    expect(ask(typed, { status: "[[done]]", end: "done" }, { base: deed })).toEqual({
      lines: [
        "This task was finished after you opened it.",
        "The task stays finished, so it cannot take the new status.",
      ],
      rows: [],
      canKeepMine: false,
    });
  });

  it("offers no Keep mine for an evergreen made of a dropped task", () => {
    const base = noteOf('kind: "[[tasks]]"', "due: 2026-10-27", 'list: "[[Home]]"');
    const typed: Partial<TaskEdit> = { kind: "[[series]]", due: null, list: null };

    expect(ask(typed, { kind: "[[deeds]]", end: "dropped" }, { base })).toMatchObject({
      rows: [],
      canKeepMine: false,
    });
  });

  it.each<[string, Partial<TaskEdit>, Partial<SeenTask>]>([
    ["Dropped on a finished task", { status: "[[dropped]]" }, { status: "[[done]]", end: "done" }],
    ["Someday on a dropped task", { status: "[[someday]]" }, { status: "[[dropped]]", end: "dropped" }],
  ])("offers no Keep mine for %s", (_what, typed, found) => {
    expect(ask(typed, found, { base: deed })).toMatchObject({ rows: [], canKeepMine: false });
  });

  it("quotes no status when a finished deed becomes a task", () => {
    const typed: Partial<TaskEdit> = { kind: "[[tasks]]", status: null };

    expect(ask(typed, { status: "[[done]]", end: "done" }, { base: deed })).toMatchObject({
      rows: [],
      canKeepMine: true,
    });
  });

  it("keeps the other changes beside a status", () => {
    const typed: Partial<TaskEdit> = { status: "[[someday]]", name: "Call Dad" };

    expect(ask(typed, { status: "[[done]]", end: "done" }, { base: deed })).toMatchObject({
      lines: [
        "This task was finished after you opened it.",
        "Keep mine saves your other changes. The task stays finished, so it cannot take the new status.",
      ],
      canKeepMine: true,
    });
  });
});
