import * as fc from "fast-check";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { referenceLines } from "@/lib/references/links";
import { changedFields, draftOf, type EditField } from "@/lib/task-edit";
import { createMemoryVault, MEMORY_ROOT } from "@/lib/vault/adapters/memory";
import { FieldsChangedError, saveTaskEdit } from "@/lib/vault/save-task-edit";
import { taskFromText } from "@/stores/tasks/task-notes";
import { propertyRuns } from "@/testing/note-arbitraries";
import type { TaskEdit, TaskItem } from "@/types/task";
import { bodyOf } from "../model";
import { clashOf, type Clash } from "./clash";

beforeEach(() => {
  vi.spyOn(console, "log").mockImplementation(() => undefined);
});

const PATH = "Tasks/Call.md";
const today = new Date(2026, 9, 26);

const proseLine = fc.constantFrom(
  "Body.",
  "- milk",
  "  - eggs",
  "- eggs",
  "milk eggs",
  "milk",
  "eggs",
  "",
  "# Plan",
  "Bring the blue folder and the spare keys, then park behind the hall near the gate and ask.",
  "Bring the red folder and the spare keys, then park behind the school near the gate and wait.",
);
const linkLine = fc.constantFrom("[[Phone book]]", "[[Address book]]", "- [[Gran]]", "[[People/Gran|Gran]]");
const textLine = fc.constantFrom(
  "https://example.com/theirs",
  "door code 4411",
  "door code 4412",
  "see page 9",
  "[[Gran]] page 2",
  "Phone book",
  "```",
);

type Note = { head: string[]; section: string[] | null; tail: string[] };

const noteArb: fc.Arbitrary<Note> = fc.record({
  head: fc.array(proseLine, { maxLength: 6 }),
  section: fc.option(fc.array(fc.oneof(linkLine, textLine), { maxLength: 5 })),
  tail: fc.constantFrom<string[]>([], [], [], ["## Later", "Tidy."]),
});

const bodyText = ({ head, section, tail }: Note) =>
  bodyOf([...head, ...(section == null ? [] : ["", "## Reference", "", ...section, ""]), ...tail].join("\n"));

const spliced = (from: string[], line: fc.Arbitrary<string>) =>
  fc.array(fc.tuple(fc.nat(), fc.nat({ max: 1 }), line), { maxLength: 3 }).map((edits) => {
    const next = [...from];
    for (const [at, removed, added] of edits) {
      next.splice(at % (next.length + 1), removed, added);
    }
    return next;
  });

const changedNote = (note: Note): fc.Arbitrary<Note> =>
  fc.record({
    head: spliced(note.head, proseLine),
    section: fc.oneof(
      fc.constant(note.section),
      spliced(note.section ?? [], linkLine),
      spliced(note.section ?? [], fc.oneof(linkLine, textLine)),
    ),
    tail: fc.constant(note.tail),
  });

const fieldsArb = fc.record(
  {
    title: fc.constantFrom("Call", "Call Dad", "Call Gran"),
    due: fc.constantFrom("2026-10-27", "2026-11-02T09:00", "2026-11-02"),
    recurrence: fc.constantFrom(
      "FREQ=MONTHLY",
      "FREQ=MONTHLY;BYDAY=MO;BYSETPOS=1",
      "FREQ=MONTHLY;BYDAY=MO;BYSETPOS=2",
      "FREQ=MONTHLY;BYDAY=MO;BYSETPOS=1;COUNT=9",
      "FREQ=WEEKLY",
      "FREQ=WEEKLY;BYDAY=MO",
    ),
    list: fc.constantFrom('"[[Home]]"', '"[[Main]]"'),
  },
  { requiredKeys: ["title"] },
);

const fileOf = (fields: object, body: string) =>
  ["---", 'kind: "[[tasks]]"', "created: 2026-10-20", ...Object.entries(fields).map(([key, value]) => `${key}: ${value}`), "---", body].join("\n");

const taskOf = (text: string): TaskItem => {
  const uri = `${MEMORY_ROOT}/${PATH}`;
  return taskFromText({ id: uri, uri, fileName: "Call.md", name: "Call" }, text)!;
};

const three = noteArb.chain((note) =>
  fc.tuple(
    fc.tuple(fieldsArb, fc.constant(bodyText(note))),
    fc.tuple(fieldsArb, changedNote(note).map(bodyText)),
    fc.tuple(fieldsArb, changedNote(note).map(bodyText)),
  ),
);

type Kept = { theirs: TaskEdit; after: TaskEdit; clash: Clash | null };

async function keepMine(base: TaskItem, mine: TaskItem, theirText: string): Promise<Kept> {
  const vault = createMemoryVault({ [PATH]: theirText });
  const edit = draftOf(mine);
  const theirs = draftOf(taskOf(theirText));
  try {
    const written = await saveTaskEdit(vault, base, edit);
    return { theirs, after: draftOf(written), clash: null };
  } catch (error) {
    if (!(error instanceof FieldsChangedError)) {
      throw error;
    }
    const { found } = error;
    const clash = clashOf(
      {
        draft: edit,
        base,
        expected: {},
        taken: [],
        write: { kind: "failed", reason: "changed", found },
        queued: false,
      },
      today,
    );
    const written = await saveTaskEdit(vault, base, edit, base, found);
    return { theirs, after: draftOf(written), clash };
  }
}

const isWords = (line: string) => line.trim() !== "" && line !== "## Reference";

function removedLines(from: string, to: string): string[] {
  const left = to.split("\n");
  return from
    .split("\n")
    .filter(isWords)
    .filter((line) => {
      const at = left.indexOf(line);
      if (at !== -1) {
        left.splice(at, 1);
      }
      return at === -1;
    });
}

const unmarked = (text: string) => text.replace(/[·→¶\s]/g, "");
const asNamed = (line: string) => /^\[\[([^\]/|]+)\]\]$/.exec(line)?.[1] ?? line;

const TITLES: Partial<Record<EditField, string>> = {
  name: "Name",
  due: "Due",
  recurrence: "Repeat",
  list: "List",
};

describe("for any note that two devices changed", () => {
  it("Keep mine removes nothing of theirs that the banner did not show", async () => {
    await fc.assert(
      fc.asyncProperty(three, async ([[seen, seenBody], [typed, typedBody], [other, otherBody]]) => {
        const base = taskOf(fileOf(seen, seenBody));
        const mine = taskOf(fileOf(typed, typedBody));
        const { theirs, after, clash } = await keepMine(base, mine, fileOf(other, otherBody));
        const shown = (clash?.rows ?? []).flatMap(({ whole }) => whole);
        const theirWords = unmarked(shown.map((pair) => pair.theirs).join("\n"));

        const moved = changedFields(theirs, draftOf(base));
        const lost = "body" in moved ? removedLines(theirs.body, after.body) : [];
        const unseen = lost.filter(
          (line) => ![line, asNamed(line)].some((each) => theirWords.includes(unmarked(each))),
        );
        expect(unseen).toEqual([]);
        for (const [field, title] of Object.entries(TITLES)) {
          if (field in moved && field in changedFields(after, theirs)) {
            expect(clash?.rows.map((row) => row.title)).toContain(title);
          }
        }
        for (const pair of shown) {
          expect(pair.mine).not.toBe(pair.theirs);
        }
      }),
      propertyRuns,
    );
  });

  it("text under Reference that the user left alone stays", async () => {
    const texts = (body: string) =>
      referenceLines(body).filter(({ isLink }) => !isLink).map(({ line }) => line);
    await fc.assert(
      fc.asyncProperty(three, async ([[seen, seenBody], [typed, typedBody], [other, otherBody]]) => {
        fc.pre(!`${seenBody}${typedBody}${otherBody}`.includes("```"));
        const base = taskOf(fileOf(seen, seenBody));
        const mine = taskOf(fileOf(typed, typedBody));
        fc.pre(typedBody !== seenBody && texts(typedBody).join("\n") === texts(seenBody).join("\n"));
        const { after } = await keepMine(base, mine, fileOf(other, otherBody));

        expect(texts(after.body)).toEqual(texts(otherBody));
      }),
      propertyRuns,
    );
  });
});
