import { describe, expect, it } from "vitest";
import { insertMention, mentionAt } from "./mention";

describe("mentionAt", () => {
  it("finds the bare @ Add types", () => {
    expect(mentionAt("@", 1)).toEqual({ start: 0, end: 1, query: "" });
  });

  it("reads the letters after the @", () => {
    expect(mentionAt("ate @oat", 8)).toEqual({
      start: 4,
      end: 8,
      query: "oat",
    });
  });

  it("opens after a bullet and after a bracket", () => {
    expect(mentionAt("up\n@oats", 8)?.query).toBe("oats");
    expect(mentionAt("(see @oat", 9)?.query).toBe("oat");
  });

  it("ends the mention at a space", () => {
    expect(mentionAt("@oat with milk", 14)).toBeNull();
    expect(mentionAt("@oat with milk", 4)?.query).toBe("oat");
  });

  it("ignores an address and a second @", () => {
    expect(mentionAt("me@example", 10)).toBeNull();
    expect(mentionAt("@@oat", 5)).toBeNull();
  });

  it("opens nothing inside an unfinished link", () => {
    expect(mentionAt("[[@oat", 6)).toBeNull();
    expect(mentionAt("[[oatmeal]] @oa", 16)?.query).toBe("oa");
  });

  it("reads the line the caret sits on", () => {
    expect(mentionAt("one\n@oat\ntwo", 8)).toEqual({
      start: 4,
      end: 8,
      query: "oat",
    });
  });
});

describe("insertMention", () => {
  it("writes a wikilink in place of the typed @text", () => {
    expect(
      insertMention("ate @oat today", { start: 4, end: 8, query: "oat" }, "oatmeal"),
    ).toEqual({ text: "ate [[oatmeal]] today", caret: 15 });
  });

  it("writes the link for a bare @", () => {
    expect(
      insertMention("@", { start: 0, end: 1, query: "" }, "oatmeal"),
    ).toEqual({ text: "[[oatmeal]]", caret: 11 });
  });

  it("keeps the text for an empty name", () => {
    expect(
      insertMention("@oat", { start: 0, end: 4, query: "oat" }, "  "),
    ).toEqual({ text: "@oat", caret: 4 });
  });
});
