import { describe, expect, it } from "vitest";
import { bulletText } from "@/lib/journal/bullet";
import { addressIn, targetIn } from "@/testing/block-address";
import {
  parseDailyNote,
  planEdit,
  type JournalEdit,
} from "./format";
import {
  applyEdit,
  blockAt,
  caretAfter,
  editBetween,
  editSize,
  failed,
  fieldPlace,
  foreignLines,
  locate,
  settled,
  landing,
  blockText,
  caretAtLine,
  editOf,
  hasTypedText,
  lineAt,

  openBlock,
  openNew,
  pruned,
  typed,
  withFoodTag,
  type EditorState,
} from "./writing";

const note = "8:05\n- up\n- coffee\n\n12:40\n- ate\n";
const blocks = parseDailyNote(note);

describe("a session", () => {
  it("starts on the bottom line with a live clock", () => {
    expect(openNew()).toEqual({
      id: 0,
      target: { kind: "new", time: null },
      text: "",
      base: [],
      attempt: null,
    });
  });

  it("opens a block with its bullets and its time", () => {
    const state = openBlock(blocks, 0);
    expect(state.text).toBe("up\ncoffee");
    expect(state.target).toEqual(targetIn(note, 0));
    expect(blockText(blocks[1])).toBe("ate");
  });

  it("fixes a new block's time on the first keystroke", () => {
    const live = openNew();
    expect(typed(live, "", "09:12")).toEqual(live);
    expect(typed(live, "  ", "09:12").target).toEqual({
      kind: "new",
      time: null,
    });
    expect(typed(live, "woke", "09:12").target).toEqual({
      kind: "new",
      time: "09:12",
    });
    expect(typed(typed(live, "woke", "09:12"), "woke up", "09:30").target).toEqual(
      { kind: "new", time: "09:12" },
    );
  });

  it("waits for a letter after the bare @ that Add types", () => {
    const live = openNew();
    expect(hasTypedText("@")).toBe(false);
    expect(hasTypedText(" @ ")).toBe(false);
    expect(hasTypedText("@o")).toBe(true);
    expect(typed(live, "@", "09:12").target).toEqual({
      kind: "new",
      time: null,
    });
    expect(typed(live, "@o", "09:12").target).toEqual({
      kind: "new",
      time: "09:12",
    });
  });
});

describe("the food tag", () => {
  const food = (name: string) => name.toLowerCase() === "oatmeal";

  it("tags a line that links a food reference", () => {
    expect(withFoodTag("[[oatmeal]] with milk", food)).toBe(
      "[[oatmeal]] with milk #food",
    );
    expect(withFoodTag("[[Oatmeal|oats]] and tea", food)).toBe(
      "[[Oatmeal|oats]] and tea #food",
    );
  });

  it("leaves a line with no food link alone", () => {
    expect(withFoodTag("went for a walk", food)).toBe("went for a walk");
    expect(withFoodTag("[[Circe]]", food)).toBe("[[Circe]]");
  });

  it("keeps the tag a line already carries", () => {
    expect(withFoodTag("[[oatmeal]] #food", food)).toBe("[[oatmeal]] #food");
  });
});

describe("editOf", () => {
  it("writes nothing for a session with no text", () => {
    expect(editOf(openNew("09:12"), "09:12", blocks)).toBeNull();
    expect(editOf(openNew("09:12"), "09:12", [])).toBeNull();
  });

  it("writes nothing for a session holding only Add's @", () => {
    expect(editOf({ ...openNew(), text: "@" }, "09:12", blocks)).toBeNull();
  });

  it("adds #food to a line that links a food reference", () => {
    const isFood = (name: string) => name === "oatmeal";
    expect(
      editOf(
        { ...openNew(), text: "[[oatmeal]] with milk" },
        "09:12",
        blocks,
        isFood,
      ),
    ).toEqual({
      kind: "append",
      time: "09:12",
      lines: ["[[oatmeal]] with milk #food"],
    });
    expect(
      editOf(
        { ...openNew(), text: "[[Circe]]" },
        "09:12",
        blocks,
        isFood,
      ),
    ).toEqual({
      kind: "append",
      time: "09:12",
      lines: ["[[Circe]]"],
    });
  });

  it("appends a new block at the session's time", () => {
    expect(editOf({ ...openNew(), text: "one\n\ntwo" }, "09:12", blocks)).toEqual({
      kind: "append",
      time: "09:12",
      lines: ["one", "", "two"],
    });
  });

  it("edits a block by place and time", () => {
    expect(
      editOf({ ...openBlock(blocks, 0), text: "up" }, "09:12", blocks),
    ).toEqual({
      kind: "block",
      at: addressIn(note, 0),
      lines: ["up"],
      from: ["up", "coffee"],
    });
  });

  it("still edits a block whose text went, so it can be deleted", () => {
    expect(
      editOf({ ...openBlock(blocks, 0), text: "" }, "09:12", blocks),
    ).toMatchObject({ kind: "block", at: addressIn(note, 0) });
  });

  it("writes nothing for a block that never held a bullet", () => {
    const only = parseDailyNote("9:00\n");
    expect(editOf({ ...openBlock(only, 0), text: "" }, "09:12", only)).toBeNull();
  });

  it("deletes a cleared block that moved below an empty block at its old place", () => {
    const page = parseDailyNote("9:00\n- a\n");
    const note = "9:00\n\n9:00\n- a\n";
    const edit = editOf({ ...openBlock(page, 0), text: "" }, "09:12", parseDailyNote(note));
    expect(edit).not.toBeNull();
    expect(planEdit(note, edit!)).toEqual({ text: "9:00\n", outcome: "written" });
  });
});

describe("the caret", () => {
  const text = "one\ntwo\nthree";

  it("lands at the end of the line tapped", () => {
    expect(caretAtLine(text, 0)).toBe(3);
    expect(caretAtLine(text, 1)).toBe(7);
    expect(caretAtLine(text, 2)).toBe(13);
    expect(caretAtLine(text, 9)).toBe(13);
  });

  it("reads back the line a caret sits on", () => {
    expect(lineAt(text, 0)).toBe(0);
    expect(lineAt(text, 3)).toBe(0);
    expect(lineAt(text, 4)).toBe(1);
    expect(lineAt(text, 13)).toBe(2);
  });
});

describe("locate", () => {
  it("keeps a block that is still where it was", () => {
    const state = openBlock(blocks, 1);
    expect(locate(state, blocks).target).toEqual(state.target);
  });

  it("never moves a new line onto a block with its time", () => {
    const after = parseDailyNote(`${note}\n09:12\n- one\n`);
    const state = openNew("09:12");
    expect(locate(state, after).target).toEqual({ kind: "new", time: "09:12" });
  });

  it("waits on a new line when its block was deleted", () => {
    const state = openBlock(blocks, 0);
    const after = parseDailyNote("12:40\n- ate\n");
    expect(locate(state, after).target).toEqual({ kind: "new", time: "8:05" });
  });

  it("follows the block when another one joins above", () => {
    const state = openBlock(blocks, 1);
    const text = "7:00\n- other\n\n8:05\n- up\n- coffee\n\n12:40\n- ate\n";
    expect(locate(state, parseDailyNote(text)).target).toEqual(targetIn(text, 2));
  });

  it("finds the block it edits among two in the same minute", () => {
    const before = "8:05\n- a\n\n8:05\n- b\n";
    const state = openBlock(parseDailyNote(before), 1);
    const text = "9:00\n- new\n\n8:05\n- a\n\n8:05\n- b\n";
    expect(locate(state, parseDailyNote(text)).target).toEqual(targetIn(text, 2));
  });

  it("follows its block when another app gives it one more line", () => {
    const state = openBlock(parseDailyNote("9:00\n- fresh\n\n9:00\n- a\n"), 1);
    const text = "9:00\n- fresh\n\n9:00\n- a\n- c\n";
    expect(locate(state, parseDailyNote(text)).target).toEqual(targetIn(text, 1));
  });

  it("waits on a new line when one read brings an edit to its block and a block above", () => {
    const state = openBlock(parseDailyNote("9:00\n- a\n"), 0);
    const text = "9:00\n- fresh\n\n9:00\n- a\n- c\n";
    expect(locate(state, parseDailyNote(text)).target).toEqual({ kind: "new", time: "9:00" });
  });

  it("keeps the same session when the page reads its block the same", () => {
    const state = openBlock(blocks, 1);
    expect(locate(state, parseDailyNote(note))).toBe(state);
  });

  it("keeps a live clock live until the first keystroke", () => {
    expect(locate(openNew(), blocks).target).toEqual({ kind: "new", time: null });
  });
});

describe("settled", () => {
  const append = (lines: string[]): JournalEdit => ({
    kind: "append",
    time: "09:12",
    lines,
  });
  const onFirst = (lines: string[]): JournalEdit => ({
    kind: "block",
    at: addressIn(note, 0),
    lines,
  });

  it("moves a new session onto the block it wrote", () => {
    const text = `${note}\n09:12\n- one\n`;
    const target = landing(
      { kind: "new", time: "09:12" },
      append(["one"]),
      text,
      blocks.length,
      true,
    );
    const state = settled(
      { ...openNew("09:12"), text: "one" },
      target,
      append(["one"]),
      text,
    );
    expect(state.target).toEqual(targetIn(text, 2));
    expect(state.base).toEqual(["one"]);
  });

  it("keeps the block it was placed on when the note already held it", () => {
    const text = "09:12\n- one\n\n09:12\n- other\n";
    const target = landing(
      targetIn(text, 0),
      onFirst(["one"]),
      text,
      parseDailyNote(text).length,
      false,
    );
    expect(target).toEqual(targetIn(text, 0));
  });

  it("follows the block it rewrote when another app adds one at its minute", () => {
    const page = "9:00\n- a\n";
    const typedState = { ...openBlock(parseDailyNote(page), 0), text: "x" };
    const edit = editOf(typedState, "9:30", parseDailyNote(page))!;
    const saved = planEdit(page, edit).text;
    const target = landing(typedState.target, edit, saved, 1, true);
    const state = settled(typedState, target, edit, saved);
    const later = `${saved}\n9:00\n- z\n`;
    expect(locate(state, parseDailyNote(later)).target).toEqual(targetIn(later, 0));
  });

  it("waits on a new line once its edit took the block's last bullet", () => {
    const target = landing(
      targetIn(note, 0),
      onFirst([""]),
      "12:40\n- ate\n",
      blocks.length,
      true,
    );
    expect(target).toEqual({ kind: "new", time: "8:05" });
    const state = settled(
      { ...openBlock(blocks, 0), text: "" },
      target,
      onFirst([""]),
      "12:40\n- ate\n",
    );
    expect(state.target).toEqual({ kind: "new", time: "8:05" });
  });

  it("makes the block's bullets the base for the next save", () => {
    const state = settled(
      { ...openBlock(blocks, 0), text: "up\ncoffee\ntea" },
      targetIn(note, 0),
      onFirst(["up", "coffee", "tea"]),
      "8:05\n- up\n- coffee\n- tea\n",
    );
    expect(state.base).toEqual(["up", "coffee", "tea"]);
  });

  it("keeps the field's text when another app wrote a line", () => {
    const outside = "8:05\n- up\n- coffee\n- wrote this in Obsidian\n";
    const state = settled(
      { ...openBlock(blocks, 0), text: "up\ncoffee" },
      targetIn(note, 0),
      onFirst(["up", "coffee"]),
      outside,
    );
    // The field holds the session's lines only. The other app's line
    // stays in the note, and the base stays the field's own bullets, so
    // the next save cannot read that line as deleted.
    expect(state.text).toBe("up\ncoffee");
    expect(state.base).toEqual(["up", "coffee"]);
  });

  it("keeps the blank line Return made in the middle of a block", () => {
    const state = settled(
      { ...openBlock(blocks, 0), text: "up\n\ncoffee" },
      targetIn(note, 0),
      onFirst(["up", "", "coffee"]),
      note,
    );
    expect(state.text).toBe("up\n\ncoffee");
    expect(state.base).toEqual(["up", "coffee"]);
  });

  it("keeps the note's bullets in the base when two read alike", () => {
    const text = "9:00\n- x\n- - x\n";
    const block = parseDailyNote(text)[0];
    const target = targetIn(text, 0);
    const first = { ...openBlock([block], 0), text: "x\n- x\nmore" };
    const saved = planEdit(text, editOf(first, "9:30", [block])!).text;
    expect(saved).toBe("9:00\n- x\n- - x\n- more\n");
    const state = settled(first, target, editOf(first, "9:30", [block])!, saved);
    expect(state.base).toEqual(["x", "- x", "more"]);
    const second = { ...state, text: "- x\nmore" };
    const edit = editOf(second, "9:31", parseDailyNote(saved))!;
    expect(planEdit(saved, edit).text).toBe("9:00\n- - x\n- more\n");
  });

  it("leaves the field alone when the operator typed on", () => {
    const outside = "8:05\n- up\n- coffee\n- wrote this in Obsidian\n";
    const state = settled(
      { ...openBlock(blocks, 0), text: "up\ncoffee\nmore" },
      targetIn(note, 0),
      onFirst(["up", "coffee"]),
      outside,
    );
    expect(state.text).toBe("up\ncoffee\nmore");
    expect(state.base).toEqual(["up", "coffee"]);
  });
});

describe("a failed new line", () => {
  const append: JournalEdit = { kind: "append", time: "09:12", lines: ["kept"] };
  const typedLine = { ...openNew("09:12", 1), text: "kept" };

  it("waits on the bottom line and keeps what it tried", () => {
    const state = failed(
      { ...typedLine, target: targetIn(`${note}\n09:12\n- kept\n`, 2) },
      targetIn(`${note}\n09:12\n- kept\n`, 2),
      note,
      append,
    );
    expect(state.target).toEqual({ kind: "new", time: "09:12" });
    expect(state.attempt).toEqual({ time: "09:12", lines: ["kept"], prior: 0 });
  });

  it("takes the block it made once the note shows it, under another", () => {
    const state = failed(
      typedLine,
      { kind: "new", time: "09:12" },
      note,
      append,
    );
    const text = `${note}\n09:12\n- kept\n\n09:12\n- other\n`;
    expect(locate(state, parseDailyNote(text))).toMatchObject({
      target: targetIn(text, 2),
      base: ["kept"],
      attempt: null,
    });
  });

  it("stays a new line while the note holds only older copies", () => {
    const older = `${note}\n09:12\n- kept\n`;
    const state = failed(
      typedLine,
      { kind: "new", time: "09:12" },
      older,
      append,
    );
    expect(state.attempt?.prior).toBe(1);
    expect(locate(state, parseDailyNote(older))).toEqual(state);
    const text = `${older}\n09:12\n- kept\n`;
    expect(locate(state, parseDailyNote(text)).target).toEqual(targetIn(text, 3));
  });
});

describe("caretAfter", () => {
  it("follows the operator's blank last line below a merged one", () => {
    expect(caretAfter("up\ncoffee\n", "up\ncoffee\nwrote this\n", 11)).toBe(
      21,
    );
  });

  it("keeps the caret on the line it was on", () => {
    expect(caretAfter("up\ncoffee", "up\ncoffee\nwrote this", 10)).toBe(10);
    expect(caretAfter("up\ncoffee", "up\ncoffee\nwrote this", 2)).toBe(2);
  });

  it("stays inside a text that got shorter", () => {
    expect(caretAfter("up\ncoffee", "up", 10)).toBe(2);
  });

  it("keeps the caret on an identical line when its own copy went", () => {
    // The outside deleted the first of two equal lines. The copy the
    // caret was on went with it, and the one that stayed keeps it.
    expect(caretAfter("a\nb\na", "b\na", 1)).toBe(3);
    expect(caretAfter("a\nb\na", "a\nb", 5)).toBe(1);
  });

  it("follows its own line when a merged line joins above it", () => {
    expect(caretAfter("up\nZ\ncoffee", "up\nwrote this\nZ\ncoffee", 4)).toBe(
      15,
    );
  });
});

describe("fieldPlace", () => {
  it("follows the block a session edits when the note moves", () => {
    const before = parseDailyNote("9:00\n- one\n");
    const state = openBlock(before, 0);
    const after = parseDailyNote("7:00\n- zero\n\n9:00\n- one\n");
    expect(fieldPlace(state, after)).toBe(1);
  });

  it("keeps a new line at the bottom when its save failed", () => {
    const note = "8:05\n- a\n\n10:09\n- kept\n\n12:00\n- later\n";
    const state = {
      ...openNew("10:09"),
      text: "kept",
      attempt: { time: "10:09", lines: ["kept"], prior: 0 },
    };
    expect(fieldPlace(state, parseDailyNote(note))).toBeNull();
  });

  it("draws no field when the page is only being read", () => {
    expect(fieldPlace(null, parseDailyNote(note))).toBeNull();
  });
});

describe("blockAt", () => {
  it("names the block a session edits", () => {
    expect(blockAt(blocks, targetIn(note, 1))).toBe(1);
    expect(blockAt(blocks, targetIn("9:30\n- gone\n", 0))).toBeNull();
    expect(blockAt(blocks, { kind: "new", time: "12:40" })).toBeNull();
  });
});

describe("a stale field change", () => {
  it("reads the one run a change added or removed", () => {
    expect(editBetween("up", "upx")).toEqual({
      at: 2,
      deleted: "",
      inserted: "x",
    });
    expect(editBetween("up", "u")).toEqual({ at: 1, deleted: "p", inserted: "" });
    expect(editBetween("ate @oat today", "ate [[oatmeal]] today")).toEqual({
      at: 4,
      deleted: "@oat",
      inserted: "[[oatmeal]]",
    });
    expect(editSize(editBetween("up", "upx"))).toBe(1);
    expect(editSize(editBetween("ate @oat today", "ate [[oatmeal]] today"))).toBe(
      15,
    );
  });

  it("puts the run at the caret the app means, not the old one", () => {
    // The pick moved the caret past the link; the key landed at the old
    // mention. The app puts it where the caret now sits.
    expect(
      applyEdit("ate [[oatmeal]] today", 15, {
        at: 8,
        deleted: "",
        inserted: "!",
      }),
    ).toEqual({ text: "ate [[oatmeal]]! today", caret: 16 });
    expect(applyEdit("up", 2, { at: 1, deleted: "p", inserted: "" })).toEqual({
      text: "u",
      caret: 1,
    });
    // Select all and delete: the whole run goes, even with the caret at
    // its start.
    expect(
      applyEdit("up\ncoffee", 0, {
        at: 0,
        deleted: "up\ncoffee",
        inserted: "",
      }),
    ).toEqual({ text: "", caret: 0 });
    expect(
      applyEdit("up\ncoffee", 9, {
        at: 0,
        deleted: "up\ncoffee",
        inserted: "",
      }),
    ).toEqual({ text: "", caret: 0 });
  });
});

describe("another app's lines", () => {
  const onFirst = (lines: string[]): JournalEdit => ({
    kind: "block",
    at: addressIn(note, 0),
    lines,
  });

  it("never enter the field, blank line or not", () => {
    const outside = "8:05\n- up\n- coffee\n- wrote this in Obsidian\n";
    const state = settled(
      { ...openBlock(blocks, 0), text: "up\n\ncoffee" },
      targetIn(note, 0),
      onFirst(["up", "", "coffee"]),
      outside,
    );
    expect(state.text).toBe("up\n\ncoffee");
    expect(state.base).toEqual(["up", "coffee"]);
  });

  it("show as the block's lines the session does not hold", () => {
    const before = parseDailyNote("8:05\n- up\n- coffee\n")[0];
    const after = parseDailyNote("8:05\n- up\n- wrote this\n- coffee\n")[0];
    const state = { ...openBlock([before], 0), text: "up\n\ncoffee" };
    expect(foreignLines(state, after)).toEqual(["wrote this"]);
  });

  it("leave the block's own lines out of the rows", () => {
    const block = parseDailyNote("8:05\n- up\n- coffee\n")[0];
    const state = openBlock([block], 0);
    expect(foreignLines(state, block)).toEqual([]);
  });

  it("show a bullet that reads with a dash once", () => {
    const block = parseDailyNote("8:05\n- - x\n- coffee\n")[0];
    // The field shows `- x` for the note's `- - x`, so it holds that line.
    expect(openBlock([block], 0).text).toBe("- x\ncoffee");
    expect(foreignLines(openBlock([block], 0), block)).toEqual([]);
  });

  it("leave out a dash bullet the operator saved without its dash", () => {
    const text = "8:05\n- - x\n";
    const block = parseDailyNote(text)[0];
    const typed = { ...openBlock([block], 0), text: "x" };
    const state = settled(
      typed,
      targetIn(note, 0),
      editOf(typed, "8:30", [block])!,
      text,
    );
    expect(foreignLines(state, block)).toEqual([]);
  });

  it("leave out a line the operator edited", () => {
    const block = parseDailyNote("8:05\n- up\n- coffee\n")[0];
    const state = { ...openBlock([block], 0), text: "up\ncoffee, longer" };
    expect(foreignLines(state, block)).toEqual([]);
  });

  it("leave out a line the operator deleted", () => {
    const block = parseDailyNote("8:05\n- up\n- coffee\n")[0];
    const state = { ...openBlock([block], 0), text: "up" };
    expect(foreignLines(state, block)).toEqual([]);
  });

  it("show an edit to a held line as the note's line", () => {
    const before = parseDailyNote("8:05\n- up\n- coffee\n")[0];
    const after = parseDailyNote("8:05\n- up\n- coffee, longer\n")[0];
    expect(foreignLines(openBlock([before], 0), after)).toEqual([
      "coffee, longer",
    ]);
  });
});

/**
 * The page shows a block as the field's lines, then a row for each of
 * the note's lines the field does not show. This fuzz checks that
 * promise over any edit the operator and another app can make.
 */
describe("a line another app deleted", () => {
  const held = parseDailyNote("8:05\n- a\n- b\n")[0];

  it("leaves a field that changed nothing", () => {
    const open = openBlock([held], 0);
    const next = pruned(open, parseDailyNote("8:05\n- a\n"));
    expect(next.text).toBe("a");
    expect(next.base).toEqual(["a"]);
  });

  it("keeps a blank line the operator made", () => {
    const open = { ...openBlock([held], 0), text: "a\nb\n" };
    expect(pruned(open, parseDailyNote("8:05\n- a\n")).text).toBe("a\n");
  });

  it("stays in a field with typing, for the save to merge", () => {
    const open = { ...openBlock([held], 0), text: "a\nb\nc" };
    const note = parseDailyNote("8:05\n- a\n");
    expect(pruned(open, note)).toBe(open);
  });

  it("keeps a line the note holds in another shape", () => {
    const open = { ...openBlock([held], 0), text: "a \nb" };
    expect(pruned(open, parseDailyNote("8:05\n- a\n- b\n"))).toBe(open);
  });

  it("leaves a new line alone", () => {
    const open = { ...openNew("8:05"), text: "a" };
    expect(pruned(open, parseDailyNote("8:05\n- b\n"))).toBe(open);
  });
});

describe("the rows the page shows", () => {
  function seeded(seed: number) {
    let state = seed;
    return () => {
      state = (state + 0x6d2b79f5) | 0;
      let t = Math.imul(state ^ (state >>> 15), 1 | state);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const one = <T,>(rnd: () => number, list: T[]): T =>
    list[Math.floor(rnd() * list.length)];
  const tally = (lines: string[]) => {
    const seen = new Map<string, number>();
    for (const line of lines) {
      seen.set(line, (seen.get(line) ?? 0) + 1);
    }
    return seen;
  };

  it("shows each note line once, in the field or as a row", () => {
    const rnd = seeded(20261211);
    const failures: string[] = [];
    // A dash reads as text in the note's `- - x`, so the field and the
    // rows both see `- x`.
    const pool = ["a", "b", "- x", "coffee"];
    for (let round = 0; round < 300; round += 1) {
      const base = Array.from(
        { length: 1 + Math.floor(rnd() * 3) },
        () => one(rnd, pool),
      );
      // The operator keeps, edits or deletes each line, and may type.
      const field = base.flatMap((line) => {
        const what = Math.floor(rnd() * 3);
        return what === 0 ? [line] : what === 1 ? [`${line}!`] : [];
      });
      if (rnd() < 0.4) {
        field.push(one(rnd, ["typed", "more"]));
      }
      // Another app inserts, deletes, reorders or repeats a line.
      const note = [...base];
      const what = Math.floor(rnd() * 4);
      if (what === 0) {
        note.splice(Math.floor(rnd() * (note.length + 1)), 0, one(rnd, pool));
      } else if (what === 1 && note.length > 0) {
        note.splice(Math.floor(rnd() * note.length), 1);
      } else if (what === 2 && note.length > 1) {
        const at = Math.floor(rnd() * note.length);
        const to = Math.floor(rnd() * note.length);
        const [line] = note.splice(at, 1);
        note.splice(to, 0, line);
      } else {
        note.push(one(rnd, pool));
      }
      const text = `8:05\n${note.map((line) => `- ${line}`).join("\n")}\n`;
      const block = parseDailyNote(text)[0];
      const state = {
        ...openBlock([block], 0),
        text: field.join("\n"),
        base,
      };
      const rows = foreignLines(state, block);
      const shown = tally([...field, ...rows]);
      const fieldCount = tally(field);
      const baseCount = tally(base);
      const noteCount = tally(note);
      for (const [line, total] of noteCount) {
        const here = fieldCount.get(line) ?? 0;
        const gone = Math.max(0, (baseCount.get(line) ?? 0) - here);
        // A base line the field lost hides one note line, and the field's
        // own lines always show.
        const want = Math.max(here, total - gone);
        const got = shown.get(line) ?? 0;
        if (got !== want) {
          failures.push(
            `round ${round}: base ${JSON.stringify(base)} field ${JSON.stringify(field)} note ${JSON.stringify(note)} line ${JSON.stringify(line)}: ${got} shown, ${want} wanted`,
          );
        }
      }
      for (const line of rows) {
        if (!noteCount.has(line)) {
          failures.push(
            `round ${round}: a row ${JSON.stringify(line)} is no note line | ${JSON.stringify(note)}`,
          );
        }
      }
      // The rows keep the note's order.
      const order = rows.map((line) => note.indexOf(line));
      for (let at = 1; at < order.length; at += 1) {
        if (order[at] < order[at - 1]) {
          failures.push(
            `round ${round}: rows ${JSON.stringify(rows)} leave the note's order | ${JSON.stringify(note)}`,
          );
        }
      }
    }
    expect(failures).toEqual([]);
  });
});

describe("bullets that read alike", () => {
  const pool = ["x", "- x", "- - x", "y"];
  const blocksOf = (size: number): string[][] =>
    size === 0
      ? [[]]
      : blocksOf(size - 1).flatMap((rest) => pool.map((line) => [line, ...rest]));
  type Row = { line: string; bullet: string };
  const steps = (rows: Row[]): Row[][] => [
    ...rows.map((_row, at) => rows.filter((_kept, index) => index !== at)),
    ...["x", "- x", "- - x"].flatMap((line) =>
      rows.map((_row, at) => [
        ...rows.slice(0, at + 1),
        { line, bullet: bulletText(line) },
        ...rows.slice(at + 1),
      ]),
    ),
  ];
  const save = (state: EditorState, note: string) => {
    const edit = editOf(state, "9:30", parseDailyNote(note));
    if (edit == null) {
      return { state, text: note };
    }
    const text = planEdit(note, edit).text;
    const target = landing(state.target, edit, text, parseDailyNote(note).length, true);
    return { state: settled(state, target, edit, text), text };
  };
  const bulletsIn = (note: string) =>
    parseDailyNote(note)[0]?.entries.map((entry) => entry.text) ?? [];
  const twins = (rows: Row[]) =>
    rows.some((row) =>
      rows.some((other) => other.line === row.line && other.bullet !== row.bullet),
    );

  it("writes each field line as the bullet it stands for, save after save", () => {
    const failures: string[] = [];
    for (const size of [1, 2, 3]) {
      for (const bullets of blocksOf(size)) {
        const text = `9:00\n${bullets.map((line) => `- ${line}`).join("\n")}\n`;
        const block = parseDailyNote(text)[0];
        const start = block.entries.map((entry) => ({
          line: entry.text,
          bullet: entry.text,
        }));
        for (const once of steps(start)) {
          for (const twice of [once, ...steps(once)]) {
            if (twins(once) || twins(twice)) {
              continue;
            }
            let state = openBlock([block], 0);
            let note = text;
            for (const rows of [once, twice]) {
              state = { ...state, text: rows.map((row) => row.line).join("\n") };
              ({ state, text: note } = save(state, note));
            }
            const want = twice.map((row) => row.bullet);
            if (bulletsIn(note).join("|") !== want.join("|")) {
              failures.push(`${JSON.stringify(text)} ${JSON.stringify(state.text)}`);
            }
            const after = parseDailyNote(note)[0];
            if (after != null && foreignLines(state, after).length > 0) {
              failures.push(`rows: ${JSON.stringify(text)} ${JSON.stringify(state.text)}`);
            }
          }
        }
      }
    }
    expect(failures).toEqual([]);
  });

  it("keeps another app's look-alike line when the operator deletes theirs", () => {
    const opened = parseDailyNote("9:00\n- a\n")[0];
    let state: EditorState = { ...openBlock([opened], 0), text: "a\n- y" };
    let note = "9:00\n- a\n- - y\n";
    ({ state, text: note } = save(state, note));
    expect(note).toBe("9:00\n- a\n- y\n- - y\n");
    expect(foreignLines(state, parseDailyNote(note)[0])).toEqual(["- y"]);
    ({ text: note } = save({ ...state, text: "a" }, note));
    expect(note).toBe("9:00\n- a\n- - y\n");
  });
});
