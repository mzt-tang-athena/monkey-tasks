import { describe, expect, it } from "vitest";
import { findUnchanged, wasTakenOut, type BlockKey } from "@/lib/journal/address";
import { changeToName, openBlock, takesALineOut } from "@/lib/journal/writing";
import { parseDailyNote } from "@/lib/journal/format";
import { addressIn } from "@/testing/block-address";

const milk = "9:00\n- milk";
const early = "8:00\n- early";
const noon = "12:00\n- noon";
const tea = "23:00\n- tea";
const soy = "9:00\n- soy milk";

function noteOf(raws: string[]): string {
  return `${raws.join("\n\n")}\n`;
}

function blocksOf(raws: string[]): BlockKey[] {
  return parseDailyNote(noteOf(raws));
}

describe("the block a session remembers", () => {
  it.each<[string, string[], number, string[], number | null]>([
    ["is found in the same note", [early, milk, noon], 1, [early, milk, noon], 1],
    ["is found once blocks join around it", [early, milk], 1, [tea, early, milk, tea], 2],
    ["is found while one neighbour stays", [early, milk, noon], 1, [tea, milk, noon], 1],
    ["is found as the first block of the note", [milk], 0, [milk, tea], 0],
    ["is found beside a copy that joined elsewhere", [early, milk, noon], 1, [milk, early, milk, noon, milk], 2],
    ["is found between its twins in the same note", [milk, milk, milk], 1, [milk, milk, milk], 1],
    ["is not the copy that joined once it left", [early, milk, noon], 1, [early, noon, milk], null],
    ["is not the copy that joined once it was reworded", [early, milk], 1, [early, soy, milk], null],
    ["is not the last block of the note by its place alone", [early, milk], 1, [tea, milk], null],
    ["is not one with other lines", [early, milk, noon], 1, [early, soy, noon], null],
    ["is not the copy put back beside it once it was reworded", [early, milk, noon], 1, [early, milk, soy, noon], null],
    ["is not the copy put back beside it once it was moved", [early, milk], 1, [early, milk, "9:30\n- milk"], null],
    ["is found beside an old neighbour of the same time", [early, milk, soy, noon], 1, [milk, soy, noon], 0],
    ["is not one of two copies while a neighbour changed", [milk, noon], 0, [milk, milk, soy, noon], null],
    ["is not its twin once one of the two left", [milk, milk, noon], 1, [milk, noon], null],
  ])("%s", (_name, page, ordinal, note, found) => {
    expect(findUnchanged(blocksOf(note), addressIn(noteOf(page), ordinal))).toBe(found);
  });

  it("is the same block when another app saved its accents in the other form", () => {
    const cafe = "9:00\n- café";
    const note = blocksOf([early, cafe.normalize("NFD"), tea]);
    expect(findUnchanged(note, addressIn(noteOf([early, cafe.normalize("NFC")]), 1))).toBe(1);
  });
});

describe("a block a save took out", () => {
  it.each<[string, string[], number, string[], boolean]>([
    ["left its neighbours side by side", [early, milk, noon], 1, [early, noon], true],
    ["left them so when a copy joined elsewhere", [early, milk, noon], 1, [early, noon, milk], true],
    ["was the first", [milk, noon], 0, [noon, tea], true],
    ["was one of two twins", [milk, milk, noon], 1, [milk, noon], true],
    ["is not one of two twins while the note holds two", [milk, milk, noon], 0, [milk, soy, milk, noon], false],
    ["is not one that is still there", [early, milk, noon], 1, [early, milk, noon], false],
    ["is not one between its twins", [milk, milk, milk], 1, [milk, milk, milk], false],
    ["is not one another device reworded", [early, milk, noon], 1, [early, soy, noon], false],
  ])("%s", (_name, page, ordinal, note, out) => {
    expect(wasTakenOut(blocksOf(note), addressIn(noteOf(page), ordinal))).toBe(out);
  });
});

describe("a write that takes a line out", () => {
  it("is one that leaves fewer copies of a line", () => {
    expect(takesALineOut(noteOf([milk, milk]), noteOf([milk]))).toBe(true);
    expect(takesALineOut(noteOf([milk]), noteOf([soy]))).toBe(true);
    expect(takesALineOut(noteOf([milk]), noteOf([`${milk}\n- honey`, tea]))).toBe(false);
  });
});

describe("the change a question names", () => {
  const opened = openBlock(parseDailyNote("9:00\n- milk\n- eggs\n"), 0);

  it("is the first line written, or else the first line deleted", () => {
    expect(changeToName({ ...opened, text: "milk\noat milk" })).toEqual({ verb: "wrote", line: "oat milk" });
    expect(changeToName({ ...opened, text: "milk" })).toEqual({ verb: "deleted", line: "eggs" });
    expect(changeToName({ ...opened, text: "" })).toEqual({ verb: "deleted", line: "milk" });
  });
});
