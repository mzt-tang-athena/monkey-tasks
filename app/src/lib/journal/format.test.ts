import { describe, expect, it } from "vitest";
import { bulletText } from "@/lib/journal/bullet";
import { addressIn } from "@/testing/block-address";
import {
  bulletsOf,
  entrySegments,
  foodLabel,
  hasFoodTag,
  journalPage,
  parseDailyNote,
  planAppend,
  planEdit as planOn,
  segmentsOf,
  timeLine,
  type JournalEdit,
} from "./format";

const live = [
  "---",
  "banner_image: Attachments/Banners/office.jpg",
  "banner_position: 20",
  "---",
  "",
  "**To-do**",
  "- [ ] Call the bank",
  "",
  "8:05",
  "- Woke up early",
  "",
  "12:40",
  "- Ate: [[oatmeal]] with milk #food",
  "- Ate: [[chinese-steamed-eggs]] #food #protein",
  "",
  "19:52",
  "- Went out for dessert with others",
  "- Fixing monkey-budget category and groups issues",
  "",
  "![[daily.base]]",
  "",
].join("\n");

type PageEdit =
  | Extract<JournalEdit, { kind: "append" }>
  | (Omit<Extract<JournalEdit, { kind: "block" }>, "at"> & {
      ordinal: number;
      time: string;
    });

function planEdit(text: string, edit: PageEdit) {
  if (edit.kind === "append") {
    return planOn(text, edit);
  }
  const { ordinal, time, ...rest } = edit;
  const at = addressIn(text, ordinal);
  expect(at.block.time).toBe(time);
  return planOn(text, { ...rest, at });
}

const at = (hours: number, minutes: number) =>
  new Date(2026, 9, 26, hours, minutes);

describe("parseDailyNote", () => {
  it("reads the time blocks of a live note and skips everything else", () => {
    const blocks = parseDailyNote(live);
    expect(blocks.map((block) => block.time)).toEqual(["8:05", "12:40", "19:52"]);
    expect(blocks.map((block) => block.entries.map((entry) => entry.text))).toEqual([
      ["Woke up early"],
      [
        "Ate: [[oatmeal]] with milk #food",
        "Ate: [[chinese-steamed-eggs]] #food #protein",
      ],
      [
        "Went out for dessert with others",
        "Fixing monkey-budget category and groups issues",
      ],
    ]);
  });

  it("never starts a block inside the frontmatter", () => {
    const blocks = parseDailyNote("---\n12:40\n---\n9:00\n- in the body\n");
    expect(blocks.map((block) => block.time)).toEqual(["9:00"]);
  });

  it("ends a block at a blank or unknown line", () => {
    const blocks = parseDailyNote("9:00\n- one\nloose text\n- orphan\n10:00\n\n- after a gap\n");
    expect(blocks.map((block) => block.entries.length)).toEqual([1, 0]);
  });

  it("reads a CRLF note", () => {
    const blocks = parseDailyNote("9:00\r\n- one\r\n- two\r\n");
    expect(blocks[0].entries.map((entry) => entry.text)).toEqual(["one", "two"]);
  });

  it("gives equal blocks distinct ids", () => {
    const blocks = parseDailyNote("9:00\n- same\n\n9:00\n- same\n");
    expect(blocks[0].id).not.toBe(blocks[1].id);
  });
});

describe("food", () => {
  it("finds the #food tag as a whole word only", () => {
    expect(hasFoodTag("Ate: toast #food")).toBe(true);
    expect(hasFoodTag("toast #food, then tea")).toBe(true);
    expect(hasFoodTag("toast #Food")).toBe(true);
    expect(hasFoodTag("toast #foodie")).toBe(false);
    expect(hasFoodTag("toast #food-based")).toBe(false);
    expect(hasFoodTag("toast food")).toBe(false);
  });

  it("finds food by the tag, not the prefix", () => {
    const page = journalPage("2026-10-26", "9:00\n- toast #food\n- Ate: nothing\n");
    expect(page.food.map((line) => line.label)).toEqual(["toast"]);
  });

  it("lists the food lines newest last with plain labels", () => {
    const page = journalPage("2026-10-26", live);
    expect(page.food.map(({ time, label }) => ({ time, label }))).toEqual([
      { time: "12:40", label: "oatmeal with milk" },
      { time: "12:40", label: "chinese-steamed-eggs #protein" },
    ]);
  });

  it("shows a link's alias when it has one", () => {
    expect(foodLabel("Ate: [[oatmeal|porridge]] #food")).toBe("porridge");
  });

  it("draws Ate as a label, hides #food and keeps other tags", () => {
    const [block] = parseDailyNote("9:00\n- Ate: [[oatmeal]] hot #food #protein\n");
    expect(entrySegments(block.entries[0])).toEqual([
      { kind: "ate", text: "Ate" },
      { kind: "text", text: " " },
      { kind: "link", text: "oatmeal", name: "oatmeal" },
      { kind: "text", text: " hot " },
      { kind: "tag", text: "#protein" },
    ]);
  });
});

describe("segmentsOf", () => {
  it("cuts links and tags out of plain text", () => {
    expect(segmentsOf("met [[Sam Lee#work|Sam]] about #budget")).toEqual([
      { kind: "text", text: "met " },
      { kind: "link", text: "Sam", name: "Sam Lee" },
      { kind: "text", text: " about " },
      { kind: "tag", text: "#budget" },
    ]);
  });

  it("leaves a hash inside a word alone", () => {
    expect(segmentsOf("issue a#1")).toEqual([{ kind: "text", text: "issue a#1" }]);
  });
});

describe("planEdit", () => {
  const append = (time: string, lines: string[]): PageEdit => ({
    kind: "append",
    time,
    lines,
  });
  const block = (
    ordinal: number,
    time: string,
    lines: string[],
  ): PageEdit => ({ kind: "block", ordinal, time, lines });

  it("appends a new block before the embed", () => {
    const plan = planEdit(live, append("20:15", ["new line"]));
    expect(plan.outcome).toBe("written");
    expect(plan.text.slice(plan.text.indexOf("\n20:15"))).toBe(
      "\n20:15\n- new line\n\n![[daily.base]]\n",
    );
  });

  it("writes nothing for an append with no bullet", () => {
    expect(planEdit(live, append("20:15", ["  ", ""]))).toEqual({
      text: live,
      outcome: "unchanged",
    });
  });

  it("rewrites one line and keeps every other line's bytes", () => {
    const before = live.split("\n");
    const plan = planEdit(
      live,
      block(1, "12:40", [
        "Ate: [[oatmeal]] with milk #food",
        "Ate: [[chinese-steamed-eggs]] and toast #food #protein",
      ]),
    );
    expect(plan.outcome).toBe("written");
    const after = plan.text.split("\n");
    expect(after).toHaveLength(before.length);
    const changed = after.filter((line, index) => line !== before[index]);
    expect(changed).toEqual([
      "- Ate: [[chinese-steamed-eggs]] and toast #food #protein",
    ]);
    expect(plan.text.indexOf("- Ate: [[oatmeal]] with milk #food")).toBe(
      live.indexOf("- Ate: [[oatmeal]] with milk #food"),
    );
  });

  it("keeps a line it did not touch byte for byte", () => {
    const note = "8:05\n-  two spaces before  \n- plain\n";
    const plan = planEdit(note, block(0, "8:05", ["two spaces before", "changed"]));
    expect(plan.text).toBe("8:05\n-  two spaces before  \n- changed\n");
  });

  it("deletes a line emptied in the middle", () => {
    const plan = planEdit(live, block(2, "19:52", ["Went out for dessert with others"]));
    expect(plan.outcome).toBe("written");
    expect(plan.text).toContain(
      "19:52\n- Went out for dessert with others\n",
    );
    expect(plan.text).not.toContain("Fixing monkey-budget");
  });

  it("inserts a line under the same time", () => {
    const plan = planEdit(live, block(2, "19:52", [
      "Went out for dessert with others",
      "Fixing monkey-budget category and groups issues",
      "A new thought",
    ]));
    expect(plan.text).toContain(
      "- Fixing monkey-budget category and groups issues\n- A new thought\n",
    );
  });

  it("drops a typed bullet marker so the line does not double", () => {
    const plan = planEdit("8:05\n- one\n", block(0, "8:05", ["- one", "- two"]));
    expect(plan.text).toBe("8:05\n- one\n- two\n");
  });

  it("removes a block whose last bullet went, and one gap", () => {
    const note = "8:05\n- up\n\n12:40\n- ate\n\n19:52\n- out\n\n![[daily.base]]\n";
    const plan = planEdit(note, block(1, "12:40", [""]));
    expect(plan.text).toBe("8:05\n- up\n\n19:52\n- out\n\n![[daily.base]]\n");
  });

  it("removes the first block without a leading gap", () => {
    const note = "---\nx: y\n---\n\n8:05\n- up\n\n12:40\n- ate\n";
    const plan = planEdit(note, block(0, "8:05", []));
    expect(plan.text).toBe("---\nx: y\n---\n\n12:40\n- ate\n");
  });

  it("removes a block that ends a note with no trailing break", () => {
    expect(planEdit("12:40\n- ate\n\n19:52\n- out", block(1, "19:52", []))).toEqual({
      text: "12:40\n- ate\n",
      outcome: "written",
    });
  });

  it("removes the only block and leaves an empty note", () => {
    expect(planEdit("9:00\n- one\n", block(0, "9:00", [])).text).toBe("");
  });

  it("gives a time-only block its first bullet", () => {
    expect(planEdit("9:00\n\n10:00\n- two\n", block(0, "9:00", ["one"]))).toEqual({
      text: "9:00\n- one\n\n10:00\n- two\n",
      outcome: "written",
    });
  });

  it("puts a break under a time line that ends the file", () => {
    expect(planEdit("9:00", block(0, "9:00", ["one"]))).toEqual({
      text: "9:00\n- one",
      outcome: "written",
    });
  });

  it("keeps a CRLF note's line ending", () => {
    expect(
      planEdit("9:00\r\n- one\r\n- two\r\n", block(0, "9:00", ["one", "three"])).text,
    ).toBe("9:00\r\n- one\r\n- three\r\n");
  });

  it("writes nothing when the block already reads the same", () => {
    expect(planEdit(live, block(0, "8:05", ["Woke up early"]))).toEqual({
      text: live,
      outcome: "unchanged",
    });
  });

  describe("finds its block in the note as it is now", () => {
    const page = "9:00\n- coffee\n\n9:00\n- walk\n";
    const walk = (lines: string[]): JournalEdit => ({
      kind: "block",
      at: addressIn(page, 1),
      lines,
      from: ["walk"],
    });

    it("edits the right block when another app added one above", () => {
      const outside = "8:00\n- woke\n\n9:00\n- obsidian\n\n" + page;
      expect(planOn(outside, walk(["long walk"]))).toEqual({
        text: "8:00\n- woke\n\n9:00\n- obsidian\n\n9:00\n- coffee\n\n9:00\n- long walk\n",
        outcome: "written",
      });
    });

    it("edits the right one of two blocks at one time", () => {
      expect(planOn(page, walk(["long walk"])).text).toBe(
        "9:00\n- coffee\n\n9:00\n- long walk\n",
      );
      const first: JournalEdit = {
        kind: "block",
        at: addressIn(page, 0),
        lines: ["black coffee"],
        from: ["coffee"],
      };
      expect(planOn(page, first).text).toBe(
        "9:00\n- black coffee\n\n9:00\n- walk\n",
      );
    });

    it("edits a block another app gave one more line", () => {
      const outside = "9:00\n- coffee\n\n9:00\n- walk\n- dog\n";
      expect(planOn(outside, walk(["long walk"])).text).toBe(
        "9:00\n- coffee\n\n9:00\n- long walk\n- dog\n",
      );
    });

    it("stops when another app changed the block and added one at its time", () => {
      const outside = "9:00\n- coffee\n\n9:00\n- obsidian\n\n9:00\n- walk\n- dog\n";
      expect(planOn(outside, walk(["long walk"]))).toEqual({ text: outside, outcome: "stale" });
    });

    it("stops when another app changed more than one line of the block", () => {
      const outside = "9:00\n- coffee\n\n9:00\n- walk\n- dog\n- cat\n";
      expect(planOn(outside, walk(["long walk"]))).toEqual({ text: outside, outcome: "stale" });
    });

    describe("another app re-saved the block in NFD", () => {
      const nfc = "10:00\n- caf\u00e9\n";
      const cafe: JournalEdit = {
        kind: "block",
        at: addressIn(nfc, 0),
        lines: ["caf\u00e9 latte"],
        from: ["caf\u00e9"],
      };

      it("edits it, not a new block at its time above", () => {
        const outside = "10:00\n- fresh\n\n10:00\n- cafe\u0301\n";
        expect(planOn(outside, cafe).text).toBe(
          "10:00\n- fresh\n\n10:00\n- caf\u00e9 latte\n",
        );
      });

      it("edits it, not an empty block at its time above", () => {
        const outside = "10:00\n\n10:00\n- cafe\u0301\n";
        expect(planOn(outside, cafe).text).toBe("10:00\n\n10:00\n- caf\u00e9 latte\n");
      });
    });

    it("stops when two blocks at its time share its lines alike", () => {
      const ab = "9:00\n- a\n- b\n";
      const edit: JournalEdit = {
        kind: "block",
        at: addressIn(ab, 0),
        lines: ["a", "b", "new"],
        from: ["a", "b"],
      };
      const outside = "9:00\n- a\n- q\n\n9:00\n- a\n- z\n";
      expect(planOn(outside, edit)).toEqual({ text: outside, outcome: "stale" });
    });

    it("stops for every block of a tie, not only the first", () => {
      const page = "9:00\n- a\n- x\n\n9:00\n- a\n- y\n";
      const outside = "9:00\n- a\n- q\n\n9:00\n- a\n- r\n";
      for (const ordinal of [0, 1]) {
        const edit: JournalEdit = {
          kind: "block",
          at: addressIn(page, ordinal),
          lines: ["a", "new"],
          from: ["a"],
        };
        expect(planOn(outside, edit)).toEqual({ text: outside, outcome: "stale" });
      }
    });

    it("stops when another page block is as near the note's block", () => {
      const page = "9:00\n- a\n- x\n\n9:00\n- a\n- y\n";
      const outside = "9:00\n- a\n";
      for (const ordinal of [0, 1]) {
        const edit: JournalEdit = {
          kind: "block",
          at: addressIn(page, ordinal),
          lines: ["a", "new"],
          from: ["a"],
        };
        expect(planOn(outside, edit)).toEqual({ text: outside, outcome: "stale" });
      }
    });

    it("edits its block beside an unchanged block that reads near it", () => {
      const page = "9:00\n- a\n- b\n\n9:00\n- a\n";
      const outside = "9:00\n- a\n- b\n- d\n\n9:00\n- a\n";
      const edit: JournalEdit = {
        kind: "block",
        at: addressIn(page, 0),
        lines: ["a", "b", "new"],
        from: ["a", "b"],
      };
      expect(planOn(outside, edit).text).toBe("9:00\n- a\n- b\n- new\n- d\n\n9:00\n- a\n");
    });

    it("stops when another app deleted the block", () => {
      const outside = "8:00\n- woke\n\n9:00\n- coffee\n";
      expect(planOn(outside, walk(["long walk"]))).toEqual({
        text: outside,
        outcome: "stale",
      });
    });

    it("stops when another app copied the block and dropped another", () => {
      const outside = "9:00\n- walk\n\n10:00\n- tea\n\n9:00\n- walk\n";
      expect(planOn(outside, walk(["long walk"]))).toEqual({ text: outside, outcome: "stale" });
    });

    it("edits the copy left when another app removed one of two copies", () => {
      const twins = "9:00\n- walk\n\n9:00\n- walk\n";
      const second: JournalEdit = {
        kind: "block",
        at: addressIn(twins, 1),
        lines: ["long walk"],
        from: ["walk"],
      };
      expect(planOn("9:00\n- walk\n", second)).toEqual({ text: "9:00\n- long walk\n", outcome: "written" });
    });
  });

  it("keeps a line another app wrote in the same block", () => {
    const outside = "19:52\n- Went out for dessert with others\n- Plan the weekend hike\n- Wrote this in Obsidian\n";
    const plan = planEdit(outside, {
      kind: "block",
      ordinal: 0,
      time: "19:52",
      lines: ["Went out for dessert with others", "Plan the weekend hike today"],
      from: ["Went out for dessert with others", "Plan the weekend hike"],
    });
    expect(plan.outcome).toBe("written");
    expect(plan.text).toBe(
      "19:52\n- Went out for dessert with others\n- Plan the weekend hike today\n- Wrote this in Obsidian\n",
    );
  });

  it("keeps a line another app added above the session's change", () => {
    const outside = "19:52\n- Went out for dessert with others\n- Wrote this in Obsidian\n- Plan the weekend hike\n";
    const plan = planEdit(outside, {
      kind: "block",
      ordinal: 0,
      time: "19:52",
      lines: ["Went out for dessert with others", "Plan the weekend hike today"],
      from: ["Went out for dessert with others", "Plan the weekend hike"],
    });
    expect(plan.text).toBe(
      "19:52\n- Went out for dessert with others\n- Wrote this in Obsidian\n- Plan the weekend hike today\n",
    );
  });

  it("keeps a line another app deleted", () => {
    const outside = "19:52\n- Went out for dessert with others\n";
    const plan = planEdit(outside, {
      kind: "block",
      ordinal: 0,
      time: "19:52",
      lines: ["Went out for dessert with others", "Plan the weekend hike today"],
      from: ["Went out for dessert with others", "Plan the weekend hike"],
    });
    expect(plan.text).toBe(
      "19:52\n- Went out for dessert with others\n- Plan the weekend hike today\n",
    );
  });

  it("writes nothing when another app deleted a line the session holds", () => {
    const outside = "19:52\n- Went out for dessert with others\n";
    const plan = planEdit(outside, {
      kind: "block",
      ordinal: 0,
      time: "19:52",
      lines: ["Went out for dessert with others", "Plan the weekend hike"],
      from: ["Went out for dessert with others", "Plan the weekend hike"],
    });
    expect(plan).toEqual({ text: outside, outcome: "unchanged" });
  });

  it("never writes back a line another app deleted", () => {
    const outside = "19:52\n- Went out for dessert with others\n";
    const plan = planEdit(outside, {
      kind: "block",
      ordinal: 0,
      time: "19:52",
      lines: [
        "Went out for dessert with others",
        "Plan the weekend hike",
        "Ate: toast",
      ],
      from: ["Went out for dessert with others", "Plan the weekend hike"],
    });
    // The line the session typed lands. The one the note lost stays lost,
    // because the session never touched it.
    expect(plan.text).toBe(
      "19:52\n- Went out for dessert with others\n- Ate: toast\n",
    );
  });

  it("writes nothing when the block already holds the session's lines", () => {
    const applied =
      "19:52\n- Went out for dessert with others\n- Plan the weekend hike today\n";
    const plan = planEdit(applied, {
      kind: "block",
      ordinal: 0,
      time: "19:52",
      lines: ["Went out for dessert with others", "Plan the weekend hike today"],
      from: ["Went out for dessert with others", "Plan the weekend hike"],
    });
    expect(plan).toEqual({ text: applied, outcome: "unchanged" });
  });

  it("adds no duplicate when a retry lands on a write that already applied", () => {
    const applied =
      "19:52\n- Went out for dessert with others\n- Plan the weekend hike\n";
    const plan = planEdit(applied, {
      kind: "block",
      ordinal: 0,
      time: "19:52",
      lines: ["Went out for dessert with others", "Plan the weekend hike"],
      from: ["Went out for dessert with others"],
    });
    expect(plan).toEqual({ text: applied, outcome: "unchanged" });
  });

  it("keeps a dash-prefixed bullet when the session changed nothing", () => {
    expect(
      planEdit("9:00\n- - x\n", {
        kind: "block",
        ordinal: 0,
        time: "9:00",
        lines: ["x"],
        from: ["- x"],
      }),
    ).toEqual({ text: "9:00\n- - x\n", outcome: "unchanged" });
  });

  it("adds a line to a dash-prefixed bullet without rewriting it", () => {
    const plan = planEdit("9:00\n- - x\n", {
      kind: "block",
      ordinal: 0,
      time: "9:00",
      lines: ["- x", "new"],
      from: ["- x"],
    });
    expect(plan.outcome).toBe("written");
    expect(plan.text).toBe("9:00\n- - x\n- new\n");
  });

  it("keeps the other bullet's bytes when one of two alike goes", () => {
    const alike = (lines: string[]) =>
      planEdit("9:00\n- x\n- - x\n", {
        kind: "block",
        ordinal: 0,
        time: "9:00",
        lines,
        from: ["x", "- x"],
      });
    expect(alike(["- x"])).toEqual({ text: "9:00\n- - x\n", outcome: "written" });
    expect(alike(["x"])).toEqual({ text: "9:00\n- x\n", outcome: "written" });
  });

  it("keeps the other bullet's bytes beside another app's line", () => {
    const plan = planEdit("9:00\n- x\n- - x\n- wrote this\n", {
      kind: "block",
      ordinal: 0,
      time: "9:00",
      lines: ["- x"],
      from: ["x", "- x"],
    });
    expect(plan.text).toBe("9:00\n- - x\n- wrote this\n");
  });

  it("drops a typed marker on a new line beside a dash bullet", () => {
    const plan = planEdit("9:00\n- - x\n", {
      kind: "block",
      ordinal: 0,
      time: "9:00",
      lines: ["- x", "- y"],
      from: ["- x"],
    });
    expect(plan.text).toBe("9:00\n- - x\n- y\n");
  });

  it("keeps a dash-prefixed bullet when no base came with the save", () => {
    expect(
      planEdit("9:00\n- - x\n", block(0, "9:00", ["- x", "new"])).text,
    ).toBe("9:00\n- - x\n- new\n");
  });

  it("keeps each kept bullet's own ending in a mixed note", () => {
    expect(
      planEdit(
        "9:00\r\n- one\r\n- two\n- three\r\n",
        block(0, "9:00", ["one", "new", "two", "three"]),
      ).text,
    ).toBe("9:00\r\n- one\r\n- new\r\n- two\n- three\r\n");
  });

  it("starts a line added under a note's unbroken last line on its own line", () => {
    expect(planEdit("9:00\n- one", block(0, "9:00", ["one", "two"])).text).toBe(
      "9:00\n- one\n- two",
    );
  });

  it("keeps a kept line's own ending when the line after it goes", () => {
    expect(planEdit("9:00\r\n- a\n- b\r\n", block(0, "9:00", ["a"])).text).toBe(
      "9:00\r\n- a\n",
    );
  });

  it("keeps a changed bullet's indent, marker and trailing spaces", () => {
    expect(
      planEdit("9:00\n- shop\n  -  milk  \n", block(0, "9:00", ["shop", "oat milk"])).text,
    ).toBe("9:00\n- shop\n  -  oat milk  \n");
  });

  it("keeps a changed bullet's indent beside another app's line", () => {
    const plan = planEdit("9:00\n- shop\n\t- milk\n- wrote this\n", {
      kind: "block",
      ordinal: 0,
      time: "9:00",
      lines: ["shop", "oat milk"],
      from: ["shop", "milk"],
    });
    expect(plan.text).toBe("9:00\n- shop\n\t- oat milk\n- wrote this\n");
  });

  it("deletes a line another app saved in another Unicode form", () => {
    const plan = planEdit("9:00\n- cafe\u0301\n- tea\n", {
      kind: "block",
      ordinal: 0,
      time: "9:00",
      lines: ["tea"],
      from: ["caf\u00e9", "tea"],
    });
    expect(plan.text).toBe("9:00\n- tea\n");
  });

  it("never reads a block from frontmatter behind a byte order mark", () => {
    expect(parseDailyNote("\uFEFF---\n9:30\n- x\n---\n\n10:00\n- y\n")).toMatchObject([
      { time: "10:00", entries: [{ text: "y" }] },
    ]);
  });

  it("never touches the frontmatter or a to-do bullet", () => {
    const plan = planEdit(live, block(0, "8:05", ["Woke up early, before the alarm!"]));
    const before = live.split("\n");
    const after = plan.text.split("\n");
    expect(after.slice(0, 7)).toEqual(before.slice(0, 7));
    expect(after.at(-1)).toBe(before.at(-1));
  });
});

describe("bulletText", () => {
  it("drops a typed marker and the edge spaces", () => {
    expect(bulletText("  - two  ")).toBe("two");
    expect(bulletText("-5 degrees")).toBe("-5 degrees");
    expect(bulletsOf(["", " one ", "-  two"])).toEqual(["one", "two"]);
  });
});

describe("timeLine", () => {
  it("pads the time", () => {
    expect(timeLine(at(0, 7))).toBe("00:07");
  });
});

describe("planAppend", () => {
  const block = "20:15\n- new line";

  it("inserts before the embed and keeps every earlier byte", () => {
    const { text, appended } = planAppend(live, block);
    const prefix = live.slice(0, live.indexOf("\n![[daily.base]]"));
    expect(appended).toBe(true);
    expect(text.startsWith(prefix)).toBe(true);
    expect(text.slice(prefix.length)).toBe(
      "\n20:15\n- new line\n\n![[daily.base]]\n",
    );
  });

  it("writes a new note as the block alone", () => {
    expect(planAppend("", block).text).toBe("20:15\n- new line\n");
  });

  it("appends after a note with no trailing newline", () => {
    expect(planAppend("9:00\n- one", block).text).toBe(
      "9:00\n- one\n\n20:15\n- new line\n",
    );
  });

  it("keeps trailing blank lines after the new block", () => {
    expect(planAppend("9:00\n- one\n\n\n", block).text).toBe(
      "9:00\n- one\n\n20:15\n- new line\n\n\n",
    );
  });

  it("keeps the blank lines before the embed", () => {
    expect(planAppend("9:00\n- one\n\n\n![[daily.base]]", block).text).toBe(
      "9:00\n- one\n\n20:15\n- new line\n\n\n![[daily.base]]",
    );
  });

  it("puts a blank line between the block and an embed that had none", () => {
    expect(planAppend("9:00\n- one\n![[daily.base]]\n", block).text).toBe(
      "9:00\n- one\n\n20:15\n- new line\n\n![[daily.base]]\n",
    );
  });

  it("writes into a note that holds only the embed", () => {
    expect(planAppend("![[daily.base]]\n", block).text).toBe(
      "20:15\n- new line\n\n![[daily.base]]\n",
    );
  });

  it("keeps a CRLF note's line ending", () => {
    expect(planAppend("9:00\r\n- one\r\n\r\n![[daily.base]]\r\n", block).text).toBe(
      "9:00\r\n- one\r\n\r\n20:15\r\n- new line\r\n\r\n![[daily.base]]\r\n",
    );
  });

  it("appends after a note with only frontmatter", () => {
    expect(planAppend("---\nbanner: x\n---\n", block).text).toBe(
      "---\nbanner: x\n---\n\n20:15\n- new line\n",
    );
  });

  it("appends the same block twice on two first sends", () => {
    const once = planAppend("", block).text;
    const twice = planAppend(once, block);
    expect(twice.appended).toBe(true);
    expect(parseDailyNote(twice.text)).toHaveLength(2);
  });

  it("writes nothing for an empty block", () => {
    expect(planAppend(live, "  ")).toEqual({ text: live, appended: false });
  });
});
