import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { addressOf, blocksInPlaceOf, copiesLeftOf, findBlock, remap } from "@/lib/journal/address";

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

  it("follows a block another app changed by one line only when nothing else changed", async () => {
    const change = fc.constantFrom<"add" | "drop" | "swap">("add", "drop", "swap");
    const others = (blocks: JournalBlock[], ordinal: number) =>
      blocks.filter((_block, index) => index !== ordinal).map((block) => block.raw.normalize("NFC"));
    await fc.assert(
      fc.property(withBlocks, fc.nat(), outsideEdits, change, (note, pick, edits, how) => {
        const blocks = parseDailyNote(note.text);
        const ordinal = pick % blocks.length;
        fc.pre(new Set(blocks.map((block) => block.raw)).size === blocks.length);
        const now = outside(note, ordinal, ownLines(edits));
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
        fc.pre(edited[now.ordinal].raw !== blocks[ordinal].raw);
        const oneLine = how !== "swap" || section.bullets.length <= 1;
        const restKept =
          now.ordinal === ordinal && JSON.stringify(others(edited, now.ordinal)) === JSON.stringify(others(blocks, ordinal));
        expect(findBlock(edited, addressOf(blocks, ordinal)!)).toBe(oneLine && restKept ? now.ordinal : null);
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
  });

  const walk = { time: "9:00", raw: "9:00\n- walk" };
  const tea = { time: "9:00", raw: "9:00\n- tea" };
  const dog = { time: "10:00", raw: "10:00\n- dog" };

  it("follows one of two copies when one outside move explains the note", () => {
    const page = [walk, tea, dog, walk];
    expect(findBlock([tea, walk, dog, walk], addressOf(page, 0)!)).toBe(1);
  });

  it("follows a block whose one line another app rewrote, and stops at two", () => {
    const page = [{ time: "9:00", raw: "9:00\n- walk\n- tea" }, dog];
    const one = [{ time: "9:00", raw: "9:00\n- walk\n- cake" }, dog];
    const two = [{ time: "9:00", raw: "9:00\n- run\n- cake" }, dog];
    expect(findBlock(one, addressOf(page, 0)!)).toBe(0);
    expect(findBlock(two, addressOf(page, 0)!)).toBeNull();
  });

  it("follows the copy another app gave a line, not its twin", () => {
    const page = [walk, walk];
    const note = [walk, { time: "9:00", raw: "9:00\n- walk\n- dog" }];
    expect(findBlock(note, addressOf(page, 1)!)).toBe(1);
    expect(findBlock(note, addressOf(page, 0)!)).toBe(0);
  });

  it("stops when one outside move could have taken either copy", () => {
    const page = [walk, tea, dog, walk];
    expect(findBlock([tea, dog, walk, walk], addressOf(page, 0)!)).toBeNull();
  });
});

describe("the lines a lost block left in the note", () => {
  const milk = (time: string) => ({ time, raw: `${time}\n- milk` });
  const dog = { time: "10:00", raw: "10:00\n- dog" };

  it("does not take a twin's line for the block's own", () => {
    const at = addressOf([milk("9:00"), milk("9:00"), dog], 0)!;
    expect(copiesLeftOf("milk", at, [milk("9:00"), dog])).toBe(0);
    expect(copiesLeftOf("milk", at, [milk("9:00"), dog, milk("9:00")])).toBe(1);
  });

  it("finds a block that another app may have reworded", () => {
    const at = addressOf([milk("9:00"), dog], 0)!;
    const soyMilk = (time: string) => ({ time, raw: `${time}\n- soy milk` });
    const cat = { time: "11:00", raw: "11:00\n- cat" };
    expect(blocksInPlaceOf(at, [dog])).toEqual([]);
    expect(blocksInPlaceOf(at, [soyMilk("9:00"), dog])).toEqual([0]);
    expect(blocksInPlaceOf(at, [cat, soyMilk("9:00"), dog])).toEqual([1]);
    expect(blocksInPlaceOf(at, [cat, soyMilk("9:30"), dog])).toEqual([]);
  });

  it("leaves out a neighbour at the same time", () => {
    const walk = { time: "9:00", raw: "9:00\n- walk" };
    const rice = { time: "9:00", raw: "9:00\n- rice" };
    const cat = { time: "11:00", raw: "11:00\n- cat" };
    const at = addressOf([walk, milk("9:00"), dog], 1)!;
    expect(blocksInPlaceOf(at, [walk, rice, dog, cat])).toEqual([1]);
    expect(blocksInPlaceOf(at, [rice, dog, cat])).toEqual([0]);
    expect(blocksInPlaceOf(at, [walk, walk, dog, cat])).toEqual([1]);
    expect(blocksInPlaceOf(at, [walk, dog, cat])).toEqual([]);
  });

  it("finds a line another app moved to a time that held none, though a copy elsewhere went", () => {
    const at = addressOf([milk("9:00"), milk("10:00"), dog], 0)!;
    expect(copiesLeftOf("milk", at, [milk("9:30"), dog])).toBe(1);
  });
});
