import { describe, expect, it } from "vitest";
import { journalPage, parseDailyNote, planEdit } from "./format";
import {
  afterReadingBack,
  drawWaiting,
  editOf,
  failed,
  fieldPlace,
  hasUnsavedText,
  landing,
  locate,
  locateOnPage,
  lostBlock,
  mayHaveLanded,
  openBlock,
  openNew,
  type EditorState,
} from "./writing";

const day = "2026-12-25";
const note = "9:00\n- breakfast\n- eggs\n\n12:00\n- lunch\n";

function newLine(text: string, id = 1): EditorState {
  return { ...openNew("22:00", id), day, text };
}

function afterFailedSave(state: EditorState, text = note) {
  const blocks = parseDailyNote(text);
  const edit = editOf(state, "22:00", blocks)!;
  const plan = planEdit(text, edit);
  const landed = landing(state.target, edit, plan.text, blocks.length, true);
  return { waits: failed(state, state.target, text, edit, state.base, landed), written: plan.text };
}

function drawn(text: string, lines: EditorState[]): string[] {
  return drawWaiting(journalPage(day, text), text, lines).blocks.map((block) => block.raw);
}

describe("an edit whose save failed", () => {
  const edited = { ...openBlock(parseDailyNote(note), 0, 1, day), text: "breakfast" };

  it("did not land while the note holds the old block, whatever another app added", () => {
    const { waits } = afterFailedSave(edited);
    const blocks = parseDailyNote(`${note}\n9:00\n- breakfast\n`);
    const placed = locate(waits, blocks);

    expect(placed.base).toEqual(["breakfast", "eggs"]);
    expect(placed.target).toEqual(openBlock(blocks, 0).target);
  });

  it("landed when the note holds the block it wrote and not the old one", () => {
    const { waits, written } = afterFailedSave(edited);
    const placed = locate(waits, parseDailyNote(written));

    expect(placed.base).toEqual(["breakfast"]);
    expect(placed.tried).toBeUndefined();
  });

  it("stays landed once the app has read that, even with the old block back in the note", () => {
    const { waits, written } = afterFailedSave(edited);
    const known = afterReadingBack(waits, parseDailyNote(written));
    const blocks = parseDailyNote(`${written}\n9:00\n- breakfast\n- eggs\n`);

    expect(known.tried?.readBack).toBe("landed");
    expect(locate(known, blocks).base).toEqual(["breakfast"]);
  });

  it("draws its edit on a page that is older than the landing", () => {
    const { waits, written } = afterFailedSave(edited);
    const known = afterReadingBack(waits, parseDailyNote(written));

    expect(locateOnPage(known, parseDailyNote(note))).toBe(known);
    expect(drawn(note, [known])).toEqual(["9:00\n- breakfast", "12:00\n- lunch"]);
  });
});

describe("a new line whose save failed", () => {
  it("is found in a block another app added a bullet to", () => {
    const { waits, written } = afterFailedSave(newLine("tea"));
    const placed = locate(waits, parseDailyNote(`${written}- milk\n`));

    expect(placed.target.kind).toBe("block");
    expect(placed.base).toEqual(["tea"]);
  });

  it("is not taken for another app's block of the same minute once the app read it missing", () => {
    const { waits } = afterFailedSave(newLine("tea"));
    const known = afterReadingBack(waits, parseDailyNote(note));
    const blocks = parseDailyNote(`${note}\n22:00\n- tea\n- milk\n`);

    expect(known.tried?.readBack).toBe("missing");
    expect(locate(known, blocks)).toBe(known);
    expect(mayHaveLanded(known, known, blocks)).toBe(false);
  });

  it("may have landed when the note gained a block of its minute with other words", () => {
    const { waits } = afterFailedSave(newLine("tea"));
    const blocks = parseDailyNote(`${note}\n22:00\n- green tea\n`);

    expect(mayHaveLanded(waits, waits, blocks)).toBe(true);
    expect(afterReadingBack(waits, blocks)).toBe(waits);
    expect(mayHaveLanded(waits, waits, parseDailyNote(note))).toBe(false);
  });

  it("is lost, not unwritten, when another app deleted it after the app read it landed", () => {
    const { waits, written } = afterFailedSave(newLine("tea"));
    const known = afterReadingBack(waits, parseDailyNote(written));
    const blocks = parseDailyNote(note);

    expect(lostBlock(locate(known, blocks), blocks)).toBe(true);
  });
});

describe("text left to save", () => {
  it("is there for typing and any save that failed", () => {
    expect(hasUnsavedText(newLine("tea"))).toBe(true);
    expect(hasUnsavedText(afterFailedSave(newLine("tea")).waits)).toBe(true);
  });

  it("is not there for a bare mention, an empty line, a deletion or an untouched block", () => {
    expect(hasUnsavedText(newLine("@"))).toBe(false);
    expect(hasUnsavedText(newLine(""))).toBe(false);
    expect(hasUnsavedText({ ...openBlock(parseDailyNote(note), 0, 1, day), text: "" })).toBe(false);
    expect(hasUnsavedText({ ...afterFailedSave(newLine("tea")).waits, text: "" })).toBe(false);
    expect(hasUnsavedText(openBlock(parseDailyNote(note), 0, 1, day))).toBe(false);
  });
});

describe("the page with lines that wait", () => {
  it("shows a new line at the end and an edit in its place", () => {
    const edit = { ...openBlock(parseDailyNote(note), 0, 2, day), text: "breakfast\neggs\ntoast" };

    expect(drawn(note, [edit, newLine("tea")])).toEqual([
      "9:00\n- breakfast\n- eggs\n- toast",
      "12:00\n- lunch",
      "22:00\n- tea",
    ]);
  });

  it("leaves out a line of another day", () => {
    const page = journalPage(day, note);
    expect(drawWaiting(page, note, [{ ...newLine("tea"), day: "2026-12-24" }])).toBe(page);
  });

  it("shows the edit of a block the note lost as a new block", () => {
    const edit = { ...openBlock(parseDailyNote(note), 0, 2, day), text: "breakfast\ntoast" };

    expect(drawn("12:00\n- lunch\n- nap\n", [edit])).toEqual([
      "12:00\n- lunch\n- nap",
      "9:00\n- breakfast\n- toast",
    ]);
  });

  it("is the note's own page when nothing waits or nothing shows", () => {
    const page = journalPage(day, note);
    expect(drawWaiting(page, note, [])).toBe(page);
    expect(drawWaiting(page, note, [newLine("@")])).toBe(page);
  });

  it("opens the field on the block it draws, past a deletion above it", () => {
    const blocks = parseDailyNote(note);
    const deletion = { ...openBlock(blocks, 0, 2, day), text: "" };
    const page = drawWaiting(journalPage(day, note), note, [deletion]);

    expect(page.blocks.map((block) => block.raw)).toEqual(["12:00\n- lunch"]);
    expect(fieldPlace(openBlock(blocks, 1, 3, day), page.blocks)).toBe(0);
  });

  it("counts a waiting food line", () => {
    const page = drawWaiting(journalPage(day, note), note, [newLine("Ate: [[Egg]] #food")]);
    expect(page.food).toHaveLength(1);
  });
});
