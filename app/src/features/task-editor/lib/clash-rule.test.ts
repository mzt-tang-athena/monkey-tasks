import * as fc from "fast-check";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ruleWords } from "@/lib/recurrence";
import { attachReference, detachReference, parseReferences, partsOf } from "@/lib/references/links";
import {
  changedFields,
  NOT_ON_AN_EVERGREEN,
  seenIn,
  type EditField,
  type SeenTask,
} from "@/lib/task-edit";
import { createMemoryVault } from "@/lib/vault/adapters/memory";
import { propertyRuns, propertyRunsIn } from "@/testing/note-arbitraries";
import { sheetOn, taskIn, type Sheet } from "@/testing/two-devices";
import type { TaskEdit } from "@/types/task";
import { bodyOf, kindWords, noteText, statusWords } from "../model";
import type { Clash } from "./clash";
import type { Pair } from "./differences";

beforeEach(() => {
  vi.spyOn(console, "log").mockImplementation(() => undefined);
});

const long = "Bring the blue folder and the spare keys, then park behind the hall near the gate";
const bodyLine = fc.constantFrom(
  "Body.",
  "- milk",
  "  - eggs",
  "- eggs",
  "milk eggs",
  "milk",
  "milk\teggs",
  "eggs  ",
  "",
  "  ",
  "# Plan",
  `${long} and ask.`,
  `${long} and  ask.`,
  `${long.replace("blue", "red")} and wait.`,
  `- ${long}, or ring the desk first.`,
  `  - ${long}, or ring the desk first.`,
  `- ${long}, or ring the desk first.  `,
);
const underReference = fc.constantFrom(
  "[[Phone book]]",
  "[[Address book]]",
  "- [[Gran]]",
  "[[People/Gran|Gran]]",
  "[[Phone book]] [[Gran]]",
  "https://example.com/theirs",
  "door code 4411",
  "door code 4412",
  "[[Gran]] page 2",
  "Phone book",
  "",
);

type Body = { note: string[]; under: string[] | null; after: string[] };
type Note = Omit<TaskEdit, "body"> & { completed: string | null; body: Body };

const bodyText = ({ note, under, after }: Body) =>
  `\n${[...note, ...(under == null ? [] : ["", "## Reference", "", ...under, ""]), ...after].join("\n")}\n`;

const spliced = (from: string[], line: fc.Arbitrary<string>) =>
  fc.array(fc.tuple(fc.nat(), fc.nat({ max: 1 }), fc.option(line)), { maxLength: 3 }).map((edits) =>
    edits.reduce((lines, [at, removed, added]) => {
      const next = [...lines];
      next.splice(at % (next.length + 1), removed, ...(added == null ? [] : [added]));
      return next;
    }, from),
  );

const bodyArb = fc.record<Body>({
  note: fc.array(bodyLine, { minLength: 1, maxLength: 6 }),
  under: fc.option(fc.array(underReference, { minLength: 1, maxLength: 4 })),
  after: fc.constantFrom<string[]>([], [], [], ["## Later", "Tidy."]),
});

const changedBody = (body: Body): fc.Arbitrary<Body> =>
  fc.record({
    note: spliced(body.note, bodyLine),
    under: fc.oneof(fc.constant(body.under), spliced(body.under ?? [], underReference)),
    after: fc.constant(body.after),
  });

const due = fc.constantFrom("2026-10-27", "2026-10-30", "2026-10-31", "2026-11-02T09:00");
const recurrence = fc.constantFrom(
  "FREQ=DAILY",
  "FREQ=WEEKLY",
  "FREQ=WEEKLY;BYDAY=MO",
  "FREQ=MONTHLY",
  "FREQ=MONTHLY;BYDAY=MO;BYSETPOS=1",
  "FREQ=MONTHLY;BYDAY=MO;BYSETPOS=2",
);
const status = fc.constantFrom("[[active]]", "[[someday]]", "[[backlog]]");
const plain = {
  name: fc.constantFrom("Call", "Call Dad", "Call Gran"),
  list: fc.constantFrom("Home", "Work", null),
  reminders: fc.constantFrom<string[][]>([], ["2026-10-27T08:00"], ["2026-10-28T10:00"]),
  alertWeight: fc.constantFrom<TaskEdit["alertWeight"][]>("quiet", "harsh"),
};

const valid = (note: Note): Note => {
  switch (note.kind) {
    case "[[series]]":
      return { ...note, ...NOT_ON_AN_EVERGREEN };
    case "[[deeds]]":
      return { ...note, status: note.status ?? "[[backlog]]" };
    case "[[quests]]":
      return { ...note, status: null, due: note.due ?? "2026-10-27" };
    default:
      return { ...note, status: null };
  }
};

const kind = fc.constantFrom<NonNullable<TaskEdit["kind"]>[]>("[[tasks]]", "[[tasks]]", "[[deeds]]", "[[quests]]", "[[series]]");
const noteArb = fc
  .record<Note>({
    ...plain,
    kind,
    status,
    due: fc.option(due),
    recurrence: fc.option(recurrence),
    completed: fc.constant(null),
    body: bodyArb,
  })
  .map(valid);

const elsewhere = (note: Note): fc.Arbitrary<Note> =>
  fc
    .record(
      {
        ...plain,
        kind,
        status: fc.oneof(status, fc.constant("[[dropped]]")),
        due: fc.option(due),
        recurrence: fc.option(recurrence),
        completed: fc.constant("2026-10-25T10:00"),
        body: changedBody(note.body),
      },
      { requiredKeys: [] },
    )
    .map((changes) => valid({ ...note, ...changes }));

type Change = (draft: TaskEdit) => Partial<TaskEdit>;

const pickedKind = (picked: TaskEdit["kind"]): Change => (draft) => {
  switch (picked) {
    case "[[series]]":
      return { kind: picked, ...NOT_ON_AN_EVERGREEN };
    case "[[deeds]]":
      return { kind: picked, status: draft.status ?? "[[backlog]]" };
    case "[[quests]]":
      return { kind: picked, status: null, due: draft.due ?? "2026-10-27" };
    default:
      return { kind: picked, status: null };
  }
};

const unlessEvergreen = (change: Change): Change => (draft) =>
  draft.kind === "[[series]]" ? {} : change(draft);

const changeArb = (note: Note): fc.Arbitrary<Change> =>
  fc.oneof(
    plain.name.map((name): Change => () => ({ name })),
    kind.map(pickedKind),
    status.map((picked): Change => (draft) => (draft.kind === "[[deeds]]" ? { status: picked } : {})),
    due.map((picked) => unlessEvergreen(() => ({ due: picked }))),
    fc.constant(unlessEvergreen((draft) => (draft.kind === "[[quests]]" ? {} : { due: null }))),
    fc.option(recurrence).map((picked) => unlessEvergreen(() => ({ recurrence: picked }))),
    plain.list.map((list) => unlessEvergreen(() => ({ list }))),
    plain.reminders.map((reminders) => unlessEvergreen(() => ({ reminders }))),
    plain.alertWeight.map((alertWeight) => unlessEvergreen(() => ({ alertWeight }))),
    changedBody(note.body).map((body): Change => () => ({ body: bodyOf(noteText(bodyText(body))) })),
    fc.constantFrom("Gran", "Phone book").map((name): Change => ({ body }) => ({
      body: parseReferences(body).includes(name) ? detachReference(body, name) : attachReference(body, name),
    })),
  );

const fileOf = (note: Note) => {
  const lines = [
    `kind: "${note.kind}"`,
    note.kind === "[[series]]" ? 'makes: "[[tasks]]"' : null,
    "created: 2026-10-20",
    note.completed == null ? null : `completed: ${note.completed}`,
    `title: ${note.name}`,
    note.status == null ? null : `status: "${note.status}"`,
    note.due == null ? null : `due: ${note.due}`,
    note.recurrence == null ? null : `recurrence: ${note.recurrence}`,
    note.list == null ? null : `list: "[[${note.list}]]"`,
    note.alertWeight === "harsh" ? "alert weight: harsh" : null,
    ...(note.reminders.length === 0 ? [] : ["reminders:", ...note.reminders.map((at) => `  - ${at}`)]),
  ];
  return ["---", ...lines.filter((line) => line != null), "---", bodyText(note.body)].join("\n");
};

type Story = { seen: string; changes: Change[]; theirs: string; later: string | null; first: "mine" | "theirs" };

const storyArb: fc.Arbitrary<Story> = noteArb.chain((note) =>
  elsewhere(note).chain((theirs) =>
    fc.record({
      seen: fc.constant(fileOf(note)),
      changes: fc.array(changeArb(note), { minLength: 1, maxLength: 3 }),
      theirs: fc.constant(fileOf(theirs)),
      later: fc.option(elsewhere(theirs).map(fileOf)),
      first: fc.constantFrom<Story["first"][]>("mine", "theirs"),
    }),
  ),
);

const TITLES: Record<Exclude<keyof SeenTask, "body">, string> = {
  name: "Name",
  kind: "Kind",
  status: "Status",
  due: "Due",
  recurrence: "Repeat",
  list: "List",
  reminders: "Reminders",
  alertWeight: "Alarm",
  end: "State",
};

const readAloud = (text: string) => text.normalize("NFC").replace(/\s+/g, " ").trim();
const asNamed = (line: string) => /^\[\[([^\]/|]+)\]\]$/.exec(line)?.[1] ?? line;

function drawnLines(text: string): string[] {
  return /^(Not there|No note|No reference)$/.test(text)
    ? []
    : text.replace(/·/g, " ").replace(/→/g, "\t").replace(/¶\n/g, "\n").split("\n").map(asNamed);
}

function left(from: string[], without: string[]): string[] {
  const rest = [...without];
  return from.filter((line) => {
    const at = rest.indexOf(line);
    if (at !== -1) {
      rest.splice(at, 1);
    }
    return at === -1;
  });
}

const changedLines = (mine: string[], theirs: string[]) => ({
  mine: left(mine, theirs).sort(),
  theirs: left(theirs, mine).sort(),
});

function inner(lines: string[]): string[] {
  if (lines.join("").trim() === "") {
    return [];
  }
  return lines.join("\n").replace(/^\n|\n$/g, "").split("\n");
}

function linesOf(body: string, isWhole: boolean): string[] {
  const parts = partsOf(body);
  if (isWhole || parts == null) {
    return inner(body.split("\n")).map(asNamed);
  }
  const under = inner(parts.section.map(({ line }) => line));
  return [...inner(parts.head), ...(under.length > 0 ? under : [parts.heading])].map(asNamed);
}

const oddSpaces = (text: string) =>
  text.split("\n").flatMap((line) => line.match(/^\s+|\s+$|\t/g) ?? []).join("|") +
  /\n*$/.exec(text)![0].length;

type Outcome = { mine: SeenTask; theirs: SeenTask };

export function unshown({ rows, lines, canKeepMine }: Clash, { mine, theirs }: Outcome): string[] {
  const problems: string[] = [];
  const check = (is: boolean, what: string) => void (is || problems.push(what));
  const differs = changedFields(mine, theirs);
  const row = (title: string) => rows.find((each) => each.title === title);
  check(canKeepMine === Object.keys(differs).length > 0, "Keep mine is offered when it does something");
  check(canKeepMine || !lines.join().includes("Keep mine"), "Keep mine is named only beside its button");
  check(rows.length > 0 || lines.join().includes("cannot"), "a reason when there is nothing to compare");

  for (const [field, title] of Object.entries(TITLES) as [Exclude<keyof SeenTask, "body">, string][]) {
    const pair = row(title)?.whole[0];
    const inKind = field === "status" && theirs.end !== "open" && "kind" in differs;
    check((pair != null) === (field in differs && !inKind), `a ${title} row only when it differs`);
  }
  const kindPair = row("Kind")?.whole[0];
  const statusPair = row("Status")?.whole[0] ?? (theirs.end === "open" ? undefined : kindPair);
  const repeat = row("Repeat")?.whole[0];
  for (const side of ["mine", "theirs"] as const) {
    const after = { mine, theirs }[side];
    check(kindPair == null || kindPair[side].startsWith(kindWords(after.kind)), `${side}: the Kind that is saved`);
    check(
      statusPair == null || after.status == null || statusPair[side].includes(statusWords(after.status)),
      `${side}: the Status that is saved`,
    );
    const { recurrence: rule, due: day } = after;
    check(
      repeat == null ||
        repeat[side] === (rule ?? "Not set") ||
        repeat[side].startsWith(rule == null ? "Doesn't repeat" : (ruleWords(rule, day) ?? "Custom repeat")),
      `${side}: the Repeat words of the date that is saved`,
    );
  }

  const text = rows.filter(({ title }) => title === "Note" || title === "Reference").flatMap(({ whole }) => whole);
  check(text.length > 0 === "body" in differs, "a Note or Reference row only when it differs");
  if ("body" in differs) {
    const below = (body: string) => partsOf(body)?.tail.join() ?? "";
    const isMoved = below(mine.body) !== below(theirs.body);
    const real = changedLines(linesOf(mine.body, isMoved), linesOf(theirs.body, isMoved));
    const drawn = changedLines(
      text.flatMap((pair) => drawnLines(pair.mine)),
      text.flatMap((pair) => drawnLines(pair.theirs)),
    );
    const onlyEdges = real.mine.length + real.theirs.length === 0;
    check(
      onlyEdges || JSON.stringify(drawn) === JSON.stringify(real),
      `every line that differs, as it is: ${JSON.stringify({ real, drawn })}`,
    );
  }
  for (const { whole, brief, isCut } of rows) {
    const same = ({ mine: a, theirs: b }: Pair) => readAloud(a) === readAloud(b);
    check(!whole.some(same), "no whole pair reads the same");
    check(!brief.some(same), "no short pair reads the same");
    check(isCut || JSON.stringify(brief) === JSON.stringify(whole), "a way to the full text");
    check(
      whole.every(({ mine: a, theirs: b }) => /[·→¶]/.test(`${a}${b}`) || oddSpaces(a) === oddSpaces(b)),
      `a mark on spacing that differs: ${JSON.stringify(whole)}`,
    );
  }
  check(lines.length > 0, "a first line");
  return problems;
}

async function outcomeOf(sheet: Sheet): Promise<Outcome> {
  const [kept, taken] = [sheet.copy(), sheet.copy()];
  await kept.keepMine();
  await taken.useTheirs();
  expect([kept.isSaved(), taken.isSaved()]).toEqual([true, true]);
  return { mine: seenIn(taskIn(kept.note())), theirs: seenIn(taskIn(taken.note())) };
}

const UNTIED: EditField[] = ["name", "kind", "status", "due", "list", "reminders", "alertWeight"];

describe("for any task that two devices changed", () => {
  it.each(propertyRunsIn(10))("the banner shows every difference between what the two buttons leave, from story $path", async (runs) => {
    await fc.assert(
      fc.asyncProperty(storyArb, async ({ seen, changes, theirs, later, first }) => {
        const sheet = sheetOn(createMemoryVault, seen);
        const opened = sheet.session().draft;
        const draft = changes.reduce((edit, change) => ({ ...edit, ...change(edit) }), opened);
        const typed = changedFields(draft, opened);
        let told = "";
        sheet.otherDevice(theirs);
        await sheet.change(typed);
        let clash = sheet.asks();
        for (let round = 0; clash != null && round < 2; round += 1) {
          const outcome = await outcomeOf(sheet);
          expect(unshown(clash, outcome)).toEqual([]);
          told += [...clash.rows.map(({ title }) => title), ...clash.lines].join("\n").toLowerCase();
          for (const field of UNTIED) {
            const isLost = (after: SeenTask) => field in typed && field in changedFields({ [field]: draft[field] }, after);
            if (draft[field] != null && isLost(outcome.mine) && isLost(outcome.theirs)) {
              expect(told).toContain(TITLES[field as keyof typeof TITLES].toLowerCase());
            }
          }

          const before = sheet.note();
          if (round === 0 && later != null) {
            sheet.otherDevice(later);
          }
          const moved = sheet.note() === before ? {} : changedFields(seenIn(taskIn(sheet.note())), seenIn(taskIn(before)));
          await (first === "mine" ? sheet.keepMine() : sheet.useTheirs());
          clash = sheet.asks();
          if (Object.keys(moved).length > 0) {
            expect(sheet.note()).toBe(later);
          } else {
            expect(sheet.isSaved()).toBe(true);
            expect(seenIn(taskIn(sheet.note()))).toEqual(outcome[first]);
          }
        }
        expect(sheet.isSaved()).toBe(true);
      }),
      runs,
    );
  });

  it("text under Reference that the user left alone stays", async () => {
    const texts = (body: string) =>
      (partsOf(body)?.section ?? [])
        .filter(({ line, isLink }) => !isLink && line !== "")
        .map(({ line }) => line);
    const bodies = noteArb.chain((note) =>
      fc.tuple(fc.constant(note), changedBody(note.body), changedBody(note.body)),
    );
    await fc.assert(
      fc.asyncProperty(bodies, async ([note, mine, other]) => {
        const body = bodyOf(noteText(bodyText(mine)));
        const [seen, theirs] = [fileOf(note), fileOf({ ...note, body: other })];
        fc.pre(texts(body).join("\n") === texts(taskIn(seen).body).join("\n"));
        const sheet = sheetOn(createMemoryVault, seen);
        sheet.otherDevice(theirs);
        await sheet.change({ body });
        await sheet.keepMine();

        expect(texts(taskIn(sheet.note()).body)).toEqual(texts(taskIn(theirs).body));
      }),
      propertyRuns,
    );
  });
});
