import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { addressOf, findBlock, remap } from "@/lib/journal/address";
import { readsAs } from "@/lib/journal/bullet";
import { parseDailyNote, type JournalBlock } from "@/lib/journal/format";
import {
  blockOrdinalOf,
  blockSectionOf,
  editElsewhere,
  noteArb,
  outsideEditArb,
  ownLines,
  propertyRuns,
  renderNote,
  type Note,
  type OutsideEdit,
  type Section,
} from "@/testing/note-arbitraries";

const withBlocks = noteArb.filter((note) => note.blocks.length > 0);
const outsideEdits = fc.array(outsideEditArb, { maxLength: 6 });

function copiesOf(blocks: JournalBlock[], raw: string): number {
  return blocks.filter((block) => block.raw === raw).length;
}

function atTime(edits: readonly OutsideEdit[], time: string | null): OutsideEdit[] {
  return edits.map((edit) =>
    time == null || !("section" in edit) || edit.section.kind !== "block"
      ? edit
      : { ...edit, section: { ...edit.section, time } },
  );
}

function sectionAt(note: Note, ordinal: number): Section {
  return note.shape.sections[blockSectionOf(note.shape, ordinal)];
}

function outside(note: Note, ordinal: number, edits: readonly OutsideEdit[]) {
  const moved = editElsewhere(note.shape, blockSectionOf(note.shape, ordinal), edits);
  return {
    blocks: parseDailyNote(renderNote(moved.shape).text),
    ordinal: blockOrdinalOf(moved.shape, moved.target),
    shape: moved.shape,
    target: moved.target,
  };
}

describe("a block address", () => {
  it("survives any outside edit elsewhere when the block's lines are its own", async () => {
    await fc.assert(
      fc.property(withBlocks, fc.nat(), outsideEdits, fc.boolean(), (note, pick, edits, sameTime) => {
        const blocks = parseDailyNote(note.text);
        const ordinal = pick % blocks.length;
        fc.pre(copiesOf(blocks, blocks[ordinal].raw) === 1);
        const at = addressOf(blocks, ordinal)!;
        const time = sameTime ? blocks[ordinal].time : null;
        const now = outside(note, ordinal, atTime(ownLines(edits), time));
        expect(now.blocks[now.ordinal].raw).toBe(blocks[ordinal].raw);
        expect(findBlock(now.blocks, at)).toBe(now.ordinal);
      }),
      propertyRuns,
    );
  });

  it("never names a block that reads differently while its own still stands", async () => {
    await fc.assert(
      fc.property(
        withBlocks,
        fc.nat(),
        outsideEdits,
        fc.option(fc.nat()),
        fc.option(fc.nat()),
        (note, pick, edits, copyOnPage, copyOutside) => {
          const ordinal = pick % note.blocks.length;
          const copy = (at: number | null): OutsideEdit[] =>
            at == null ? [] : [{ kind: "insert", at, section: sectionAt(note, ordinal) }];
          const page = outside(note, ordinal, copy(copyOnPage));
          const own = page.blocks[page.ordinal];
          const now = editElsewhere(page.shape, page.target, [
            ...atTime(edits, own.time),
            ...copy(copyOutside),
          ]);
          const blocks = parseDailyNote(renderNote(now.shape).text);
          const found = findBlock(blocks, addressOf(page.blocks, page.ordinal)!);
          if (found != null) {
            expect(blocks[found].raw).toBe(own.raw);
          }
        },
      ),
      propertyRuns,
    );
  });

  it("follows a block another app edited while it keeps a line no other block holds", async () => {
    const change = fc.constantFrom<"add" | "drop" | "swap">("add", "drop", "swap");
    const lines = (block: JournalBlock) => block.entries.map((entry) => readsAs(entry.text));
    const inPlace = fc.array(
      outsideEditArb.filter((edit) => edit.kind !== "move"),
      { maxLength: 6 },
    );
    await fc.assert(
      fc.property(withBlocks, fc.nat(), inPlace, change, (note, pick, edits, how) => {
        const blocks = parseDailyNote(note.text);
        const ordinal = pick % blocks.length;
        const time = blocks[ordinal].time;
        fc.pre(new Set(blocks.map((block) => block.raw)).size === blocks.length);
        fc.pre(blocks.filter((block) => block.time === time).length === 1);
        const own = new Set(lines(blocks[ordinal]));
        fc.pre(
          blocks.every(
            (block, index) => index === ordinal || lines(block).every((line) => !own.has(line)),
          ),
        );
        const now = outside(note, ordinal, ownLines(edits));
        fc.pre(now.blocks.filter((block) => block.time === time).length === 1);
        const section = now.shape.sections[now.target] as Extract<Section, { kind: "block" }>;
        const drift = { indent: "", marker: "- ", text: "drift", trailing: "" };
        const bullets =
          how === "add"
            ? [...section.bullets, drift]
            : how === "drop"
              ? section.bullets.slice(1)
              : [drift];
        fc.pre(bullets.length !== section.bullets.length || how === "swap");
        const sections = now.shape.sections.map((each, index) =>
          index === now.target ? { ...section, bullets } : each,
        );
        const edited = parseDailyNote(renderNote({ ...now.shape, sections }).text);
        const kept = lines(edited[now.ordinal]).some((line) => own.has(line));
        expect(findBlock(edited, addressOf(blocks, ordinal)!)).toBe(kept ? now.ordinal : null);
      }),
      propertyRuns,
    );
  });

  it("pairs an edited block with the same-time block that shares its lines", () => {
    const key = (time: string, ...bullets: string[]) => ({
      time,
      raw: [time, ...bullets.map((bullet) => `- ${bullet}`)].join("\n"),
    });
    const before = [key("8:00", "up"), key("9:00", "walk"), key("10:00", "tea")];
    const after = [
      key("8:00", "up"),
      key("9:00", "obsidian"),
      key("9:00", "walk", "dog"),
      key("10:00", "tea"),
    ];
    expect(remap(before, after)).toEqual(
      new Map([
        [0, 0],
        [1, 2],
        [2, 3],
      ]),
    );
  });

  it("counts only the lines two blocks share, not how many lines a block has", () => {
    const key = (time: string, ...bullets: string[]) => ({
      time,
      raw: [time, ...bullets.map((bullet) => `- ${bullet}`)].join("\n"),
    });
    const before = [key("9:00", "walk", "tea")];
    const after = [key("9:00", "x", "y", "z"), key("9:00", "walk", "dog")];
    expect(remap(before, after)).toEqual(new Map([[0, 1]]));
    expect(findBlock(after, addressOf(before, 0)!)).toBe(1);
  });
});
