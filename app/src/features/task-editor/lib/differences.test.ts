import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { propertyRuns } from "@/testing/note-arbitraries";
import { apart, differencesOf, type Pair } from "./differences";

const opening = "Bring the blue folder and the spare keys, then park behind the hall. ";
const ending = " The door code changes each month, so ask at the desk before you go in.";

const differences = (mine: string, theirs: string) =>
  differencesOf(mine.split("\n"), theirs.split("\n"), "No note");
const first = (mine: string, theirs: string) => differences(mine, theirs).brief[0];

describe("two values side by side", () => {
  it.each<[string, string, string, Pair]>([
    ["a line break", "milk eggs", "milk\neggs", { mine: "milk eggs", theirs: "milk¶\neggs" }],
    ["a deeper bullet", "- a\n- b", "- a\n  - b", { mine: "- a¶\n- b", theirs: "- a¶\n··- b" }],
    ["a tab", "a b", "a\tb", { mine: "a b", theirs: "a→b" }],
    ["a space at the end", "a", "a ", { mine: "a", theirs: "a·" }],
    ["a line end", "a\nb", "a\r\nb", { mine: "a¶\nb", theirs: "a␍¶\nb" }],
    ["an accent built from two characters", "é", "e\u0301", { mine: "é", theirs: "e[U+0301]" }],
    ["nothing beside the words for nothing", "", "No note", { mine: "No note", theirs: "“No note”" }],
    ["a middle dot from two spaces", "4··1", "4  1 ", { mine: "4[U+00B7][U+00B7]1", theirs: "4··1·" }],
    ["an arrow from a tab", "a→b", "a\tb", { mine: "a[U+2192]b", theirs: "a→b" }],
    ["a pilcrow from a line break", "a¶\nb", "a\n\nb ", { mine: "a[U+00B6]¶\nb", theirs: "a¶\n¶\nb·" }],
    ["a return symbol from a line end", "a␍\nb", "a\r\nb", { mine: "a[U+240D]¶\nb", theirs: "a␍¶\nb" }],
  ])("tell %s apart", (_what, mine, theirs, shown) => {
    expect(apart(mine, theirs, "No note")).toEqual(shown);
  });
});

describe("the differences of two texts", () => {
  it("are the two texts whole when both are short", () => {
    const pair = { mine: "Call Dad", theirs: "Call Gran" };

    expect(differences("Call Dad", "Call Gran")).toEqual({
      brief: [pair],
      hidden: 0,
      whole: [pair],
      isCut: false,
    });
  });

  it("cut a long text beside a short one", () => {
    const long = `${opening}${ending}`;
    const { brief, whole, isCut } = differences("Bring cake.", long);

    expect(brief[0].mine).toBe("Bring cake.");
    expect(brief[0].theirs).toMatch(/^Bring the blue folder.*…$/);
    expect(whole).toEqual([{ mine: "Bring cake.", theirs: long }]);
    expect(isCut).toBe(true);
  });

  it("show the words that differ in the middle of a long text", () => {
    expect(first(`${opening}Ask about Sunday.${ending}`, `${opening}Ask about Monday.${ending}`)).toEqual({
      mine: "…the hall. Ask about Sunday. The door code changes…",
      theirs: "…the hall. Ask about Monday. The door code changes…",
    });
  });

  it("show the words around a sentence that one text lacks", () => {
    const { mine, theirs } = first(
      `${opening}Ask about Sunday.${ending}`,
      `${opening}${ending}`.replace("  ", " "),
    );

    expect(mine).toContain("Ask about Sunday.");
    expect(theirs).toBe("…park behind the hall. The door code changes…");
  });

  it("show each stretch of one paragraph, and count the ones left out", () => {
    const three = (a: string, b: string, c: string) => `${a} ${opening}${b}${ending} ${opening}${c}`;
    const { brief, hidden, whole } = differences(three("Hi", "Six.", "Bye"), three("Yo", "Ten.", "Cheers"));

    expect(brief.map(({ theirs }) => theirs)).toEqual([
      expect.stringContaining("Yo"),
      expect.stringContaining("Ten."),
    ]);
    expect(hidden).toBe(1);
    expect(whole).toEqual([{ mine: three("Hi", "Six.", "Bye"), theirs: three("Yo", "Ten.", "Cheers") }]);
  });

  it.each<[string, string, string, Pair]>([
    ["a zero-width space", "Six\u200bty", "Sixty", { mine: "Six[U+200B]ty", theirs: "Sixty" }],
    ["an accent built from two characters", "cafe\u0301", "café", { mine: "cafe[U+0301]", theirs: "café" }],
    ["one beside two spaces", "a  Six\u200bty", "a  Sixty", { mine: "a··Six[U+200B]ty", theirs: "a··Sixty" }],
  ])("show %s in the second of two short parts", (_what, mine, theirs, shown) => {
    const { brief } = differences(`Hi ${opening}${mine}${ending} `, `Yo ${opening}${theirs}${ending}`);

    expect(brief[1].mine).toContain(` ${shown.mine} The`);
    expect(brief[1].theirs).toContain(` ${shown.theirs} The`);
  });

  it("leave a joined emoji whole beside a word that differs", () => {
    const { mine } = first(`${opening}👩‍👧 Six.${ending}`, `${opening}👩‍👧 Ten.${ending}`);

    expect(mine).toContain("👩‍👧 Six.");
  });

  it("show a paragraph added at the end beside a word changed at the start", () => {
    const { brief } = differences(`Take${opening}${ending}`, `Bring${opening}${ending}\n\nDOOR CODE IS 4411`);

    expect(brief[1].mine).toBe("…desk before you go in.");
    expect(brief[1].theirs).toBe("…desk before you go in.\n\nDOOR CODE IS 4411");
  });

  it("show an empty line beside a real difference", () => {
    const above = opening.replace(/ $/, "·");

    expect(differences(`${opening}\n${ending}\nSix`, `${opening}\n\n${ending}\nTen`).whole).toEqual([
      { mine: above, theirs: `${above}¶\n` },
      { mine: "Six", theirs: "Ten" },
    ]);
  });

  it("show each line once when empty lines differ on both sides of it", () => {
    const { whole } = differences(
      `- milk\n\nmilk eggs\n  \n\nmilk\teggs`,
      `  \n${opening}${ending}\nmilk eggs\n\n\nmilk\teggs\n- milk`,
    );
    const drawn = whole.map(({ mine, theirs }) => `${mine}\n${theirs}`).join("\n");

    expect(whole[0].mine.match(/milk eggs/g)).toHaveLength(1);
    expect(whole[0].theirs).toContain("milk eggs");
    expect(drawn).toContain("ask at the desk");
  });

  it("show an empty line when nothing else differs", () => {
    expect(differences(`${opening}\n${ending}`, `${opening}\n\n${ending}`).whole).toEqual([
      { mine: opening.replace(/ $/, "·"), theirs: `${opening.replace(/ $/, "·")}¶\n` },
    ]);
  });

  it("show one changed letter in a text with no spaces", () => {
    const long = "日".repeat(150);
    const { mine, theirs } = first(`${long}月${long}`, `${long}火${long}`);

    expect(mine).toContain("月");
    expect(theirs).toContain("火");
  });

  it("never cut an emoji in half", () => {
    const { mine, theirs } = first("🙂".repeat(200), `${"🙂".repeat(150)}🙃${"🙂".repeat(49)}`);

    expect(`${mine}${theirs}`).not.toMatch(/\p{Surrogate}/u);
    expect(theirs).toContain("🙃");
  });
});

const word = fc.oneof(
  fc.constantFrom("milk", "mi\u200blk", "eggs", "Not", "there", "No", "note", "café", "cafe\u0301", "日記", "🍜", "-", "\u00a0"),
  fc.string({ unit: "grapheme", minLength: 1, maxLength: 4 }).map((text) => text.replace(/[\r\n]/g, "")),
);
const line = fc
  .tuple(fc.constantFrom("", "", "  ", "\t", "- "), fc.array(word, { maxLength: 30 }), fc.constantFrom("", "", " "))
  .map(([lead, words, trail]) => `${lead}${words.join(" ")}${trail}`);
const lines = fc.array(line, { maxLength: 8 });
const edited = fc.tuple(lines, fc.array(fc.tuple(fc.nat(), fc.nat({ max: 2 }), line), { maxLength: 5 })).map(
  ([before, edits]): [string[], string[]] => {
    const after = [...before];
    for (const [at, removed, added] of edits) {
      after.splice(at % (after.length + 1), removed, added);
    }
    return [before, after];
  },
);

const asRead = (text: string) => text.normalize("NFC").replace(/\p{Cf}/gu, "");

describe("for any two texts", () => {
  it("no pair ever looks the same on both sides", () => {
    fc.assert(
      fc.property(fc.oneof(edited, fc.tuple(lines, lines)), ([mine, theirs]) => {
        fc.pre(mine.join("\n") !== theirs.join("\n"));
        const { brief, whole } = differencesOf(mine, theirs, "No note");

        expect(whole.length).toBeGreaterThan(0);
        for (const pair of [...brief, ...whole]) {
          expect(asRead(pair.mine)).not.toBe(asRead(pair.theirs));
        }
      }),
      propertyRuns,
    );
  });
});
