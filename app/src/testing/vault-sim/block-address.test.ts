import * as fc from "fast-check";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("expo-file-system/legacy", async () => {
  const { sharedSimSaf } = await import("@/testing/vault-sim/sim-saf");
  return sharedSimSaf.legacy;
});
vi.mock("expo-file-system", async () => {
  const { sharedSimSaf } = await import("@/testing/vault-sim/sim-saf");
  return sharedSimSaf.files;
});

import { addressOf } from "@/lib/journal/address";
import { dailyPath, editNote, readDailyNote } from "@/lib/journal/daily-note";
import { parseDailyNote, planEdit, type JournalEdit } from "@/lib/journal/format";
import { editOf, openBlock } from "@/lib/journal/writing";
import { safAdapter } from "@/lib/vault/adapters/saf";
import { resetLane, runInLane } from "@/lib/vault/lane";
import {
  blockOrdinalOf,
  blockSectionOf,
  editElsewhere,
  noteArb,
  outsideEditArb,
  ownLines,
  propertyRuns,
  renderNote,
  type OutsideEdit,
} from "@/testing/note-arbitraries";
import { sharedSimSaf } from "@/testing/vault-sim/sim-saf";
import { DAY } from "@/testing/vault-sim/surfaces";

const PATH = dailyPath(DAY);

beforeEach(() => {
  sharedSimSaf.reset();
  resetLane();
});

async function openThePage(text: string) {
  const root = (await safAdapter.requestRoot())!;
  sharedSimSaf.saf.put(PATH, text);
  return { root, page: await readDailyNote(safAdapter, root, DAY) };
}

function saveOnTheNoteAsItIsNow(root: string, edit: JournalEdit) {
  return runInLane("block address", safAdapter, async (writer) => {
    const now = await readDailyNote(writer, root, DAY);
    return editNote(writer, root, { day: DAY, base: now, edit });
  });
}

describe("an edit addressed on the page, saved after another writer", () => {
  it("lands on its block when Obsidian added a block at its time above it", async () => {
    const { root, page } = await openThePage("# Today\n9:00\n- coffee\n\n9:00\n- walk\n");
    const blocks = parseDailyNote(page);
    const edit = editOf({ ...openBlock(blocks[1], 1), text: "walk\nthe dog" }, "9:30", blocks)!;

    sharedSimSaf.saf.put(PATH, "# Today\n9:00\n- obsidian\n\n9:00\n- coffee\n\n9:00\n- walk\n");
    const saved = await saveOnTheNoteAsItIsNow(root, edit);

    expect(saved.outcome).toBe("written");
    expect(sharedSimSaf.saf.text(PATH)).toBe(
      "# Today\n9:00\n- obsidian\n\n9:00\n- coffee\n\n9:00\n- walk\n- the dog\n",
    );
  });

  it("stops and writes nothing when Obsidian deleted its block", async () => {
    const { root, page } = await openThePage("9:00\n- coffee\n\n9:00\n- walk\n");
    const blocks = parseDailyNote(page);
    const edit = editOf({ ...openBlock(blocks[1], 1), text: "walk\nthe dog" }, "9:30", blocks)!;

    sharedSimSaf.saf.put(PATH, "9:00\n- coffee\n\n10:00\n- tea\n");
    const saved = await saveOnTheNoteAsItIsNow(root, edit);

    expect(saved.outcome).toBe("stale");
    expect(sharedSimSaf.saf.text(PATH)).toBe("9:00\n- coffee\n\n10:00\n- tea\n");
  });

  it("writes what the same edit addressed on the changed note writes", async () => {
    const typedLine = fc.constantFrom("✎ new", "✎ café", "- ✎ dash");
    await fc.assert(
      fc.asyncProperty(
        noteArb.filter((note) => note.blocks.some((block) => block.bullets.length > 0)),
        fc.nat(),
        fc.array(outsideEditArb, { maxLength: 6 }),
        typedLine,
        async (note, pick, edits: OutsideEdit[], line) => {
          sharedSimSaf.reset();
          resetLane();
          const { root, page } = await openThePage(note.text);
          const blocks = parseDailyNote(page);
          const filled = blocks.flatMap((block, index) => (block.entries.length > 0 ? [index] : []));
          const ordinal = filled[pick % filled.length];
          fc.pre(blocks.filter((block) => block.raw === blocks[ordinal].raw).length === 1);
          const field = [...blocks[ordinal].entries.slice(1).map((entry) => entry.text), line];
          const state = { ...openBlock(blocks[ordinal], ordinal), text: field.join("\n") };
          const edit = editOf(state, "23:58", blocks)!;

          const moved = editElsewhere(note.shape, blockSectionOf(note.shape, ordinal), ownLines(edits));
          const outside = renderNote(moved.shape).text;
          sharedSimSaf.saf.put(PATH, outside);
          const saved = await saveOnTheNoteAsItIsNow(root, edit);

          const there = addressOf(parseDailyNote(outside), blockOrdinalOf(moved.shape, moved.target))!;
          const wanted = edit.kind === "block" ? planEdit(outside, { ...edit, at: there }) : null;
          expect(saved.outcome).toBe("written");
          expect(sharedSimSaf.saf.text(PATH)).toBe(wanted?.text);
        },
      ),
      propertyRuns,
    );
  });
});
