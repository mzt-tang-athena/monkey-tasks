import { beforeEach, describe, expect, it, vi } from "vitest";
import { createMemoryVault } from "@/lib/vault/adapters/memory";
import { sheetOn, taskIn } from "@/testing/two-devices";
import type { TaskEdit } from "@/types/task";
import type { Clash } from "./clash";
import type { Pair } from "./differences";

beforeEach(() => {
  vi.spyOn(console, "log").mockImplementation(() => undefined);
});

type Note = { body?: string; [property: string]: string | undefined };

const task: Note = { kind: '"[[tasks]]"' };
const deed: Note = { kind: '"[[deeds]]"', status: '"[[active]]"' };
const done = { completed: "2026-10-25T10:00" };
const long = "Bring the blue folder and the spare keys, then park behind the hall near the gate, or ring first.";
const refs = (note: string, link: string) => `\n${note}\n\n## Reference\n\n[[${link}]]\n`;
const row = (title: string, ...pairs: Pair[]) => ({
  title,
  brief: pairs,
  hidden: 0,
  whole: pairs,
  isCut: false,
});

function noteOf({ body = "\nBody.\n", ...properties }: Note): string {
  const lines = Object.entries({ created: "2026-10-20", title: "Call", ...properties }).filter(([, value]) => value != null);
  return `---\n${lines.map(([key, value]) => `${key}: ${value}\n`).join("")}---\n${body}`;
}

async function clashing(seen: Note, typed: Partial<TaskEdit>, theirs: Note) {
  const sheet = sheetOn(createMemoryVault, noteOf(seen));
  sheet.otherDevice(noteOf({ ...seen, ...theirs }));
  await sheet.change(typed);
  return sheet;
}

async function ask(seen: Note, typed: Partial<TaskEdit>, theirs: Note) {
  return (await clashing(seen, typed, theirs)).asks();
}

async function outcomes(seen: Note, typed: Partial<TaskEdit>, theirs: Note) {
  const sheet = await clashing(seen, typed, theirs);
  const [kept, taken] = [sheet.copy(), sheet.copy()];
  await kept.keepMine();
  await taken.useTheirs();
  return {
    rows: sheet.asks()?.rows.map(({ title, whole }) => [title, ...whole.map((pair) => [pair.mine, pair.theirs])]),
    mine: taskIn(kept.note()),
    theirs: taskIn(taken.note()),
  };
}

describe("the question of a clash", () => {
  it("is not asked when the two devices changed different fields", async () => {
    const sheet = await clashing(task, { name: "Call Dad" }, { due: "2026-10-30" });

    expect(sheet.asks()).toBeNull();
    expect(sheet.isSaved()).toBe(true);
  });

  it.each<[string, Note, Partial<TaskEdit>, Note, [string, string, string]]>([
    ["a name", task, { name: "Call Dad" }, { title: "Call Gran" }, ["Name", "Call Dad", "Call Gran"]],
    ["a status", deed, { status: "[[someday]]" }, { status: '"[[backlog]]"' }, ["Status", "Someday", "Backlog"]],
    ["a list", task, { list: "Home" }, { list: '"[[Work]]"' }, ["List", "Home", "Work"]],
    ["no list", { ...task, list: '"[[Trip]]"' }, { list: "Home" }, { list: undefined }, ["List", "Home", "Main"]],
    ["a date", task, { due: "2026-10-27" }, { due: "2026-11-02T09:00" }, ["Due", "Tomorrow", "Mon, 2 Nov 9:00 AM"]],
    ["no date", { ...task, due: "2026-10-30" }, { due: "2026-10-27" }, { due: undefined }, ["Due", "Tomorrow", "No date"]],
    [
      "a repeat",
      { ...task, due: "2026-11-02" },
      { recurrence: "FREQ=DAILY" },
      { recurrence: "FREQ=WEEKLY;BYDAY=MO" },
      ["Repeat", "Every day", "Every Monday"],
    ],
    [
      "no repeat",
      { ...task, due: "2026-11-02", recurrence: "FREQ=WEEKLY" },
      { recurrence: "FREQ=DAILY" },
      { recurrence: undefined },
      ["Repeat", "Every day", "Doesn't repeat"],
    ],
    [
      "reminders",
      { ...task, reminders: "\n  - 2026-10-29T10:00" },
      { reminders: [] },
      { reminders: "\n  - 2026-10-28T10:00\n  - 2026-10-27T08:00" },
      ["Reminders", "No reminders", "Tomorrow 8:00 AM, Wed, 28 Oct 10:00 AM"],
    ],
    ["a note", task, { body: "\nAsk about Sunday\n" }, { body: "" }, ["Note", "Ask about Sunday", "No note"]],
    [
      "a link",
      task,
      { body: refs("Body.", "Phone book") },
      { body: refs("Body.", "Address book") },
      ["Reference", "Phone book", "Address book"],
    ],
    [
      "no link",
      { ...task, body: refs("Body.", "Gran") },
      { body: refs("Body.", "Phone book") },
      { body: "\nBody.\n" },
      ["Reference", "Phone book", "No reference"],
    ],
  ])("shows both values of %s", async (_what, seen, typed, theirs, [title, mine, other]) => {
    expect(await ask(seen, typed, theirs)).toEqual({
      lines: ["This task changed after you opened it."],
      rows: [row(title, { mine, theirs: other })],
      canKeepMine: true,
    });
  });

  it.each<[string, Partial<TaskEdit>, Note, Pair]>([
    [
      "two monthly repeats by their next dates",
      { recurrence: "FREQ=MONTHLY;BYDAY=MO;BYSETPOS=1" },
      { recurrence: "FREQ=MONTHLY;BYDAY=MO;BYSETPOS=2" },
      {
        mine: "Every month on Monday: Mon, 2 Nov; Mon, 7 Dec; Mon, 4 Jan 2027",
        theirs: "Every month on Monday: Mon, 9 Nov; Mon, 14 Dec; Mon, 11 Jan 2027",
      },
    ],
    [
      "two repeats with the same next dates by their rules",
      { recurrence: "FREQ=WEEKLY" },
      { recurrence: "FREQ=WEEKLY;BYDAY=TU" },
      { mine: "FREQ=WEEKLY", theirs: "FREQ=WEEKLY;BYDAY=TU" },
    ],
    [
      "no list and a list with the name of the first tab",
      { list: null },
      { list: '"[[Main]]"' },
      { mine: "Not set", theirs: "Main" },
    ],
  ])("tells %s apart", async (_what, typed, theirs, pair) => {
    const seen = { ...task, due: "2026-10-27", list: '"[[Home]]"' };

    expect((await ask(seen, typed, theirs))?.rows[0].brief).toEqual([pair]);
  });

  it("shows a Reference line that is no link when both devices changed it", async () => {
    const line = (text: string) => refs("Body.", `Phone book]]\ndoor code ${text}\n[[Gran`);
    const clash = await ask({ ...task, body: line("4410") }, { body: line("4411") }, { body: line("4412") });

    expect(clash?.rows).toEqual([
      row("Reference", {
        mine: "Phone book\ndoor code 4411\nGran",
        theirs: "Phone book\ndoor code 4412\nGran",
      }),
    ]);
  });

  it("says no change is refused when Keep mine saves it beside a line from the other device", async () => {
    const body = (note: string, ...lines: string[]) => refs(note, ["Gran]]", ...lines, "[[Dad"].join("\n"));
    const clash = await ask(
      { ...task, body: body("Body.") },
      { body: body("Mine.") },
      { body: body("Body.", "door code 4411") },
    );

    expect(clash).toEqual({
      lines: ["This task changed after you opened it."],
      rows: [row("Note", { mine: "Mine.", theirs: "Body." })],
      canKeepMine: true,
    });
  });

  it("tells a link apart from a line with the same words", async () => {
    const clash = await ask(
      task,
      { body: refs("Body.", "Gran") },
      { body: "\nBody.\n\n## Reference\n\nGran\n" },
    );

    expect(clash?.rows[0].brief).toEqual([{ mine: "[[Gran]]\nGran", theirs: "Gran" }]);
  });

  it("shows a Reference section that moved", async () => {
    const clash = await ask(
      task,
      { body: "\n## Reference\n\n[[Gran]]\n\n## Later\n\nTidy.\n" },
      { body: "\n## Later\n\nTidy.\n\n## Reference\n\n[[Gran]]\n" },
    );

    expect(clash?.rows.map(({ title }) => title)).toEqual(["Note"]);
    expect(clash?.rows[0].whole[0].mine).not.toBe(clash?.rows[0].whole[0].theirs);
  });

  it("shows the note and its links as two rows when both differ", async () => {
    const clash = await ask(task, { body: refs("Sunday", "Phone book") }, { body: refs("Monday", "Address book") });

    expect(clash?.rows.map(({ title }) => title)).toEqual(["Note", "Reference"]);
  });

  it("shows the line breaks when only the layout differs", async () => {
    const clash = await ask(task, { body: "\nmilk eggs\n" }, { body: "\nmilk\neggs\n" });

    expect(clash?.rows).toEqual([row("Note", { mine: "milk eggs", theirs: "milk¶\neggs" })]);
  });

  it("shows the first empty line of a note when nothing else differs", async () => {
    const clash = await ask(task, { body: "\nSunday\n" }, { body: "Sunday\n" });

    expect(clash?.rows).toEqual([row("Note", { mine: "¶\nSunday¶\n", theirs: "Sunday¶\n" })]);
  });

  it("shows each field when more than one clashes", async () => {
    const clash = await ask(
      task,
      { name: "Call Dad", due: "2026-10-27" },
      { title: "Call Gran", due: "2026-10-30" },
    );

    expect(clash?.rows.map(({ title }) => title)).toEqual(["Name", "Due"]);
  });
});

describe("what each button leaves", () => {
  it("shows the nesting that Keep mine takes away from a long line", async () => {
    const { rows, mine, theirs } = await outcomes(
      { ...task, body: `\n- Pack\n- ${long}\n` },
      { body: `\n- Pack\n- ${long}\n- Call\n` },
      { body: `\n- Pack\n  - ${long}\n` },
    );

    expect([mine.body, theirs.body]).toEqual([`\n- Pack\n- ${long}\n- Call\n`, `\n- Pack\n  - ${long}\n`]);
    expect(rows).toEqual([["Note", [`- ${long}¶\n- Call`, `··- ${long}`]]]);
  });

  it("shows a paragraph break beside a word that differs", async () => {
    const { rows, mine, theirs } = await outcomes(
      { ...task, body: `\n${long}\nPay\nSix\n` },
      { body: `\n${long}\nPay\nTen\n` },
      { body: `\n${long}\n\nPay\nTwo\n` },
    );

    expect([mine.body, theirs.body]).toEqual([`\n${long}\nPay\nTen\n`, `\n${long}\n\nPay\nTwo\n`]);
    expect(rows).toEqual([["Note", [long, `${long}¶\n`], ["Ten", "Two"]]]);
  });

  it.each<[string, Note, Partial<TaskEdit>, Note, string[]]>([
    [
      "Due",
      { ...task, due: "2026-10-27" },
      { kind: "[[quests]]", due: "2026-10-30" },
      { due: undefined },
      ["Quest", "Task"],
    ],
    [
      "Repeat",
      { ...task, due: "2026-10-27" },
      { kind: "[[series]]", due: null },
      { recurrence: "FREQ=DAILY" },
      ["Evergreen", "Task"],
    ],
  ])("shows the Kind that Use theirs on %s drops", async (title, seen, typed, other, kinds) => {
    const { rows, mine, theirs } = await outcomes(seen, typed, other);

    expect([mine.data?.kind, theirs.data?.kind]).toEqual([typed.kind, "[[tasks]]"]);
    expect(rows).toContainEqual(["Kind", kinds]);
    expect(rows?.map(([each]) => each)).toContain(title);
  });

  it("words the repeat of Mine with the due date that it saves", async () => {
    const { rows, mine } = await outcomes(
      { ...task, due: "2026-10-27" },
      { recurrence: "FREQ=WEEKLY" },
      { due: "2026-10-30", recurrence: "FREQ=DAILY" },
    );

    expect(mine.data).toMatchObject({ due: "2026-10-30", recurrence: "FREQ=WEEKLY" });
    expect(rows).toEqual([["Repeat", ["Every Friday", "Every day"]]]);
  });

  it("words the repeat of Theirs with the due date in the note", async () => {
    const { rows, theirs } = await outcomes(
      { ...task, due: "2026-10-27" },
      { recurrence: "FREQ=DAILY" },
      { due: "2026-10-30", recurrence: "FREQ=WEEKLY" },
    );

    expect(theirs.data).toMatchObject({ due: "2026-10-30", recurrence: "FREQ=WEEKLY" });
    expect(rows).toEqual([["Repeat", ["Every day", "Every Friday"]]]);
  });

  it("shows the Kind that Use theirs on a status drops", async () => {
    const { rows, theirs } = await outcomes(
      deed,
      { kind: "[[tasks]]", status: null },
      { status: '"[[someday]]"' },
    );

    expect(theirs.data).toMatchObject({ kind: "[[deeds]]", status: "[[someday]]" });
    expect(rows).toEqual([
      ["Kind", ["Task", "Deed"]],
      ["Status", ["No status", "Someday"]],
    ]);
  });

  it("shows the status that Use theirs on a kind drops", async () => {
    const { rows, theirs } = await outcomes(
      { ...task, due: "2026-10-27" },
      { kind: "[[deeds]]", status: "[[active]]" },
      { kind: '"[[quests]]"' },
    );

    expect(theirs.data?.kind).toBe("[[quests]]");
    expect(rows).toEqual([
      ["Kind", ["Deed", "Quest"]],
      ["Status", ["Active", "No status"]],
    ]);
  });

  it("leaves the status of a deed that both devices made", async () => {
    const { rows, theirs } = await outcomes(
      task,
      { kind: "[[deeds]]", status: "[[active]]" },
      { kind: '"[[deeds]]"', status: '"[[someday]]"' },
    );

    expect(theirs.data?.status).toBe("[[someday]]");
    expect(rows).toEqual([["Status", ["Active", "Someday"]]]);
  });

  it("leaves a deed its status when Use theirs drops the quest made of it", async () => {
    const seen = { ...deed, due: "2026-10-27" };
    const sheet = await clashing(seen, { kind: "[[quests]]", status: null }, { due: undefined });
    await sheet.useTheirs();

    expect(sheet.asks()).toBeNull();
    expect(sheet.note()).toBe(noteOf(deed));
  });

  it("shows two links on one line as they are", async () => {
    const both = refs("Body.", "Phone book]] [[Gran");
    const { rows } = await outcomes(task, { body: both }, { body: refs("Body.", "Address book") });

    expect(rows).toEqual([["Reference", ["[[Phone book]] [[Gran]]", "Address book"]]]);
  });

  it("shows a month-end repeat that a new date rewrites", async () => {
    const { rows, mine, theirs } = await outcomes(
      { ...task, due: "2026-10-15", recurrence: "FREQ=MONTHLY" },
      { due: "2026-10-31" },
      { due: "2026-10-20" },
    );

    expect(mine.data?.recurrence).not.toBe(theirs.data?.recurrence);
    expect(rows?.map(([title]) => title)).toEqual(["Due", "Repeat"]);
  });
});

describe("a change made while a save meets the other device", () => {
  const seen = { ...task, due: "2026-10-27" };
  const daily = { recurrence: "FREQ=DAILY" };

  it.each<[string, Partial<TaskEdit>, Partial<TaskEdit>, Note, Note]>([
    ["to their value", { recurrence: "FREQ=WEEKLY" }, daily, daily, daily],
    ["back to the old value", { recurrence: "FREQ=WEEKLY" }, { recurrence: null }, daily, daily],
    [
      "back to the old value, beside a new name",
      { name: "Call Dad", recurrence: "FREQ=WEEKLY" },
      { recurrence: null },
      daily,
      { ...daily, title: "Call Dad" },
    ],
    [
      "to what a finished task holds",
      { name: "Call Dad" },
      { name: "Call", due: null },
      { due: undefined, ...done },
      { due: undefined, ...done },
    ],
  ])("saves with no question when it goes %s", async (_how, typed, then, theirs, saved) => {
    const sheet = sheetOn(createMemoryVault, noteOf(seen));
    sheet.otherDevice(noteOf({ ...seen, ...theirs }));
    const first = sheet.change(typed);
    await sheet.change(then);
    await first;

    expect(sheet.asks()).toBeNull();
    expect(sheet.isSaved()).toBe(true);
    expect(taskIn(sheet.note())).toEqual(taskIn(noteOf({ ...seen, ...saved })));
  });

  it("takes away a reference that both devices added", async () => {
    const under = (...lines: string[]) => noteOf({ ...task, body: `${refs("Body.", "Gran")}${lines.join("\n")}\n` });
    const bodyOf = (note: string) => taskIn(note).body;
    const sheet = sheetOn(createMemoryVault, under("Code 1"));
    sheet.otherDevice(under("[[Phone book]]", "Code 2"));
    const first = sheet.change({ body: bodyOf(under("[[Phone book]]", "Code 1")) });
    await sheet.change({ body: bodyOf(under("Code 1")) });
    await first;

    expect(sheet.asks()).toBeNull();
    expect(sheet.note()).toBe(under("Code 2"));
  });

  it("still asks when it goes to a third value", async () => {
    const sheet = sheetOn(createMemoryVault, noteOf(seen));
    const theirs = noteOf({ ...seen, ...daily });
    sheet.otherDevice(theirs);
    const first = sheet.change({ recurrence: "FREQ=WEEKLY" });
    await sheet.change({ recurrence: "FREQ=MONTHLY" });
    await first;

    expect(sheet.asks()?.rows).toEqual([row("Repeat", { mine: "Every month", theirs: "Every day" })]);
    expect(sheet.note()).toBe(theirs);
  });
});

describe("a note that moved after the question", () => {
  it.each(["keepMine", "useTheirs"] as const)("is asked about again by %s", async (answer) => {
    const sheet = await clashing(task, { name: "Call Dad" }, { title: "Call Gran" });
    const moved = noteOf({ ...task, title: "Call Gran", due: "2026-10-30" });
    sheet.otherDevice(moved);
    await sheet[answer]();

    expect(sheet.note()).toBe(moved);
    expect(sheet.asks()?.rows).toEqual([row("Name", { mine: "Call Dad", theirs: "Call Gran" })]);

    await sheet[answer]();

    expect(sheet.isSaved()).toBe(true);
    expect(taskIn(sheet.note()).data).toMatchObject({
      title: answer === "keepMine" ? "Call Dad" : "Call Gran",
      due: "2026-10-30",
    });
  });

  it("asks nothing when Use theirs already gave up every change", async () => {
    const theirs = { due: "2026-10-30" };
    const sheet = await clashing({ ...deed, due: "2026-10-27" }, { due: null }, theirs);
    const moved = noteOf({ kind: '"[[quests]]"', ...theirs });
    sheet.otherDevice(moved);
    await sheet.useTheirs();

    expect(sheet.asks()).toBeNull();
    expect(sheet.isSaved()).toBe(true);
    expect(sheet.note()).toBe(moved);
  });

  it("is asked about again for the same field alone, when another change can save", async () => {
    const sheet = await clashing(task, { name: "Call Dad" }, { title: "Call Gran" });
    await sheet.change({ list: "Home" });
    sheet.otherDevice(noteOf({ ...task, title: "Call Gran", due: "2026-10-30" }));
    await sheet.keepMine();
    expect(sheet.asks()?.rows).toEqual([row("Name", { mine: "Call Dad", theirs: "Call Gran" })]);
    await sheet.useTheirs();

    expect(taskIn(sheet.note()).data).toMatchObject({ title: "Call Gran", list: "[[Home]]" });
  });

  it("is asked about again when it now agrees on the field of the question", async () => {
    const sheet = await clashing(task, { name: "Call Dad" }, { title: "Call Mum" });
    await sheet.change({ list: "Home" });
    const agreed = noteOf({ ...task, title: "Call Dad" });
    sheet.otherDevice(agreed);
    await sheet.keepMine();

    expect(sheet.note()).toBe(agreed);
    expect(sheet.asks()?.rows).toEqual([row("List", { mine: "Home", theirs: "Main" })]);
  });
});

describe("a second question", () => {
  it("shows a kind given up before, when Keep mine now needs it for the status", async () => {
    const seen = { ...task, due: "2026-10-27" };
    const quest = { ...seen, kind: '"[[quests]]"' };
    const sheet = await clashing(
      seen,
      { name: "Call Dad", kind: "[[deeds]]", status: "[[active]]" },
      quest,
    );
    sheet.otherDevice(noteOf({ ...quest, title: "Call Gran" }));
    await sheet.useTheirs();

    expect(sheet.asks()).toEqual({
      lines: ["This task changed after you opened it."],
      rows: [
        row("Name", { mine: "Call Dad", theirs: "Call Gran" }),
        row("Kind", { mine: "Deed", theirs: "Quest" }),
        row("Status", { mine: "Active", theirs: "No status" }),
      ],
      canKeepMine: true,
    });

    await sheet.keepMine();

    expect(taskIn(sheet.note()).data).toMatchObject({
      title: "Call Dad",
      kind: "[[deeds]]",
      status: "[[active]]",
    });
  });
});

describe("an edit made while a second question shows", () => {
  const quest = { kind: '"[[quests]]"', due: "2026-10-31" };
  const nextYear = { ...quest, due: "2027-10-27" };
  const deedNextYear = { kind: '"[[deeds]]"', status: '"[[backlog]]"', due: "2027-10-27" };
  const evergreen = { kind: '"[[series]]"', makes: '"[[tasks]]"' };

  it.each<["keepMine" | "useTheirs", string, Note]>([
    ["keepMine", "as it was", nextYear],
    ["useTheirs", "as it was", nextYear],
    ["keepMine", "on a deed", deedNextYear],
    ["useTheirs", "on a deed", deedNextYear],
  ])(
    "asks about a date that %s answered and that came back %s",
    async (answer, _how, back) => {
      const sheet = await clashing(quest, { due: "2026-10-27" }, nextYear);
      sheet.otherDevice(noteOf(evergreen));
      await sheet[answer]();
      const cameBack = noteOf(back);
      sheet.otherDevice(cameBack);
      await sheet.change({ body: "\nMine.\n" });

      expect(sheet.note()).toBe(cameBack);
      expect(sheet.asks()?.rows).toContainEqual(
        row("Due", { mine: "Tomorrow", theirs: "Wed, 27 Oct 2027" }),
      );
    },
  );

  it("saves a date that the second question shows as mine, once the note is as it was opened", async () => {
    const sheet = await clashing(quest, { due: "2026-10-27" }, nextYear);
    sheet.otherDevice(noteOf(evergreen));
    await sheet.useTheirs();
    expect(sheet.asks()?.rows).toContainEqual(row("Due", { mine: "Tomorrow", theirs: "No date" }));
    sheet.otherDevice(noteOf(quest));
    await sheet.change({ body: "\nMine.\n" });

    expect(sheet.isSaved()).toBe(true);
    expect(taskIn(sheet.note()).data?.due).toBe("2026-10-27");
  });

  it("keeps the first answer when it starts no save", async () => {
    const sheet = await clashing(task, { name: "Call Dad" }, { title: "Call Gran" });
    await sheet.change({ list: "Home" });
    sheet.otherDevice(noteOf({ ...task, title: "Call Gran", list: '"[[Away]]"' }));
    await sheet.useTheirs();
    await sheet.change({ list: "Work" });
    expect(sheet.asks()?.rows).toEqual([row("List", { mine: "Work", theirs: "Away" })]);
    await sheet.keepMine();

    expect(sheet.isSaved()).toBe(true);
    expect(taskIn(sheet.note()).data).toMatchObject({ title: "Call Gran", list: "[[Work]]" });
  });
});

describe("the question about a task that closed", () => {
  it("says that it was finished, and shows the field that Keep mine writes", async () => {
    expect(await ask(task, { name: "Call Dad" }, done)).toEqual({
      lines: [
        "This task was finished after you opened it.",
        "Keep mine saves your change. Use theirs drops it. The task stays finished.",
      ],
      rows: [row("Name", { mine: "Call Dad", theirs: "Call" })],
      canKeepMine: true,
    });
  });

  it("shows an alarm that Keep mine turns on", async () => {
    expect((await ask(task, { alertWeight: "harsh" }, done))?.rows).toEqual([
      row("Alarm", { mine: "On", theirs: "Off" }),
    ]);
  });

  it("says that it was dropped", async () => {
    const clash = await ask(task, { name: "Call Dad" }, { kind: '"[[deeds]]"', status: '"[[dropped]]"' });

    expect(clash?.lines).toEqual([
      "This task was dropped after you opened it.",
      "Keep mine saves your change. Use theirs drops it. The task stays dropped.",
    ]);
  });

  it("is not asked when the other device made the same change", async () => {
    const sheet = await clashing(task, { name: "Call Dad" }, { title: "Call Dad", ...done });

    expect(sheet.isSaved()).toBe(true);
    expect(sheet.note()).toBe(noteOf({ ...task, title: "Call Dad", ...done }));
  });

  it("names no field that the user gave up before as one it cannot take", async () => {
    const sheet = await clashing(task, { name: "Call Dad" }, { title: "Call Gran" });
    await sheet.change({ list: "Home" });
    sheet.otherDevice(noteOf({ ...task, title: "Call Gran", ...done }));
    await sheet.useTheirs();

    expect(sheet.asks()).toMatchObject({
      lines: [
        "This task was finished after you opened it.",
        "Keep mine saves your change. Use theirs drops it. The task stays finished.",
      ],
      rows: [row("List", { mine: "Home", theirs: "Main" })],
    });
  });

  it("names no cleared field as one that a dropped task cannot take", async () => {
    const clash = await ask(
      { ...task, due: "2026-10-27", list: '"[[Home]]"' },
      { kind: "[[series]]", due: null, list: null },
      { kind: '"[[deeds]]"', status: '"[[dropped]]"' },
    );

    expect(clash?.lines[1]).toBe("The task stays dropped, so it cannot take the new kind.");
  });

  it("still names what a finished task cannot take when its name then moves", async () => {
    const typed: Partial<TaskEdit> = { name: "Call Dad", kind: "[[deeds]]", status: "[[active]]" };
    const sheet = await clashing(task, typed, done);
    sheet.otherDevice(noteOf({ ...task, title: "Call Gran", ...done }));
    await sheet.keepMine();

    expect(sheet.asks()?.lines).toEqual([
      "This task changed after you opened it.",
      "Keep mine saves your other changes. The task stays finished, so it cannot take the new kind or status.",
    ]);
  });

  it("says that it is open again", async () => {
    const clash = await ask({ ...task, ...done }, { name: "Call Dad" }, { completed: undefined });

    expect(clash?.lines).toEqual([
      "This task was closed when you opened it. It is open again now.",
      "Keep mine saves your change. Use theirs drops it. The task stays open.",
    ]);
  });

  it("still shows a name that changed there too", async () => {
    expect((await ask(task, { name: "Call Dad" }, { title: "Call Gran", ...done }))?.rows).toEqual([
      row("Name", { mine: "Call Dad", theirs: "Call Gran" }),
    ]);
  });

  it("shows a name given up before, because Keep mine now writes it", async () => {
    const sheet = await clashing(task, { name: "Call Dad" }, { title: "Call Gran" });
    sheet.otherDevice(noteOf({ ...task, title: "Call Gran", ...done }));
    await sheet.useTheirs();

    expect(sheet.asks()?.lines[0]).toBe("This task was finished after you opened it.");
    expect(sheet.asks()?.rows).toEqual([row("Name", { mine: "Call Dad", theirs: "Call Gran" })]);
  });

  it.each<[string, Note, Partial<TaskEdit>, Note]>([
    ["a status alone", deed, { status: "[[someday]]" }, { status: '"[[done]]"', ...done }],
    ["Dropped on a finished task", deed, { status: "[[dropped]]" }, { status: '"[[done]]"', ...done }],
    ["Someday on a dropped task", deed, { status: "[[someday]]" }, { status: '"[[dropped]]"' }],
    [
      "an evergreen made of a dropped task",
      { ...task, due: "2026-10-27", list: '"[[Home]]"' },
      { kind: "[[series]]", due: null, list: null },
      { kind: '"[[deeds]]"', status: '"[[dropped]]"' },
    ],
  ])("offers no Keep mine for %s", async (_what, seen, typed, theirs) => {
    expect(await ask(seen, typed, theirs)).toMatchObject({ rows: [], canKeepMine: false });
  });

  it.each<[string, Partial<TaskEdit>, string, Clash["rows"]]>([
    ["alone", { due: null }, "The task stays finished, so it cannot lose its due date.", []],
    [
      "beside a new status",
      { due: null, status: "[[someday]]" },
      "The task stays finished, so it cannot take the new status or lose its due date.",
      [],
    ],
    [
      "beside a new name",
      { due: null, name: "Call Dad" },
      "Keep mine saves your other changes. The task stays finished, so it cannot lose its due date.",
      [row("Name", { mine: "Call Dad", theirs: "Call" })],
    ],
  ])("says that a finished quest keeps a date cleared %s", async (_how, typed, line, rows) => {
    const quest = { kind: '"[[quests]]"', status: undefined, ...done };

    expect(await ask({ ...deed, due: "2026-10-27" }, typed, quest)).toEqual({
      lines: ["This task was finished after you opened it.", line],
      rows,
      canKeepMine: rows.length > 0,
    });
  });

  it("says nothing of a reference that both devices added", async () => {
    const seen = { ...task, body: `${refs("Body.", "Gran")}Code 1\n` };
    const body = `${refs("Body.", "Gran")}[[Phone book]]\nCode 1\n`;
    const clash = await ask(seen, { body, name: "Call Dad" }, { body: body.replace("Code 1", "Code 2"), ...done });

    expect(clash?.lines).toEqual([
      "This task was finished after you opened it.",
      "Keep mine saves your change. Use theirs drops it. The task stays finished.",
    ]);
  });

  it("names the status that a finished task cannot take", async () => {
    const clash = await ask(deed, { status: "[[someday]]" }, { status: '"[[done]]"', ...done });

    expect(clash?.lines).toEqual([
      "This task was finished after you opened it.",
      "The task stays finished, so it cannot take the new status.",
    ]);
  });

  it("names each of three changes that a finished task cannot take", async () => {
    const clash = await ask(
      { ...task, due: "2026-10-27" },
      { kind: "[[deeds]]", status: "[[active]]", due: "2026-10-30" },
      { kind: '"[[series]]"', makes: '"[[tasks]]"', due: undefined, ...done },
    );

    expect(clash?.lines[1]).toBe(
      "The task stays finished, so it cannot take the new kind, status or due date.",
    );
  });

  it("shows the new kind of a finished deed, with no Status row", async () => {
    const clash = await ask(deed, { kind: "[[tasks]]", status: null }, { status: '"[[done]]"', ...done });

    expect(clash).toMatchObject({
      rows: [row("Kind", { mine: "Task", theirs: "Deed, Done" })],
      canKeepMine: true,
    });
  });

  it("keeps the other changes beside a status", async () => {
    const clash = await ask(
      deed,
      { status: "[[someday]]", name: "Call Dad" },
      { status: '"[[done]]"', ...done },
    );

    expect(clash).toMatchObject({
      lines: [
        "This task was finished after you opened it.",
        "Keep mine saves your other changes. The task stays finished, so it cannot take the new status.",
      ],
      rows: [row("Name", { mine: "Call Dad", theirs: "Call" })],
      canKeepMine: true,
    });
  });
});
