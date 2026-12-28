import { describe, expect, it } from "vitest";
import { excerpts } from "./excerpt";

const opening = "Bring the blue folder and the spare keys, then park behind the hall. ";
const ending = " The door code changes each month, so ask at the desk before you go in.";

describe("excerpts of two texts", () => {
  it("shows two short texts whole", () => {
    expect(excerpts("Call Dad", "Call Gran")).toEqual(["Call Dad", "Call Gran"]);
  });

  it("shows the words that differ in the middle of a long text", () => {
    const [mine, theirs] = excerpts(
      `${opening}Ask about Sunday.${ending}`,
      `${opening}Ask about Monday.${ending}`,
    );

    expect(mine).toBe("…the hall. Ask about Sunday. The door code…");
    expect(theirs).toBe("…the hall. Ask about Monday. The door code…");
  });

  it("shows the words around a sentence that one text lacks", () => {
    const [mine, theirs] = excerpts(`${opening}Ask about Sunday.${ending}`, `${opening}${ending}`.replace("  ", " "));

    expect(mine).toContain("Ask about Sunday.");
    expect(theirs).toBe("…park behind the hall. The door code changes…");
  });

  it("shows words added at the end", () => {
    const [mine, theirs] = excerpts(`${opening}${ending}`, `${opening}${ending} Bring cake.`);

    expect(theirs).toMatch(/^….*Bring cake\.$/);
    expect(mine).toMatch(/^….*you go in\.$/);
  });

  it("shows the first difference when the texts differ all the way", () => {
    const [mine, theirs] = excerpts("one two ".repeat(40), `one three ${"four ".repeat(60)}`);

    expect(mine).toMatch(/^one two one/);
    expect(theirs).toMatch(/^one three four/);
    expect(mine.length).toBeLessThanOrEqual(101);
    expect(theirs.length).toBeLessThanOrEqual(101);
  });

  it("differs for one changed letter in a text with no spaces", () => {
    const long = "日".repeat(150);
    const [mine, theirs] = excerpts(`${long}月${long}`, `${long}火${long}`);

    expect(mine).toContain("月");
    expect(theirs).toContain("火");
  });

  it("never cuts an emoji in half", () => {
    const [mine, theirs] = excerpts("🙂".repeat(200), `${"🙂".repeat(150)}🙃${"🙂".repeat(49)}`);

    expect(`${mine}${theirs}`).not.toMatch(/\p{Surrogate}/u);
    expect(theirs).toContain("🙃");
  });
});
