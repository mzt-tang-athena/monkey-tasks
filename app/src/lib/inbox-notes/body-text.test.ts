import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { linesWithEndings, noteArb, propertyRuns, TYPED } from "@/testing/note-arbitraries";
import { fieldText, typedBody } from "./body-text";
import { splitNote } from "./model";

describe("a body in a text field", () => {
  it("shows no byte order mark and no carriage return", () => {
    fc.assert(
      fc.property(noteArb, ({ text }) => {
        expect(fieldText(splitNote(text).body)).not.toMatch(/^\uFEFF|\r/);
      }),
      propertyRuns,
    );
  });

  it("goes back to the same bytes when nothing was typed", () => {
    fc.assert(
      fc.property(noteArb, ({ text }) => {
        const { body } = splitNote(text);
        expect(typedBody(text, fieldText(body))).toBe(body);
      }),
      propertyRuns,
    );
  });

  it("keeps every other line's bytes when one line changes", () => {
    fc.assert(
      fc.property(noteArb, fc.nat(), ({ text }, pick) => {
        const { body } = splitNote(text);
        const lines = fieldText(body).split("\n");
        const at = pick % lines.length;
        const typed = typedBody(text, lines.with(at, TYPED).join("\n"));

        const others = (from: string) =>
          linesWithEndings(from.replace(/^\uFEFF/, "")).filter((_, index) => index !== at);
        expect(others(typed)).toEqual(others(body));
        expect(typed.startsWith("\uFEFF")).toBe(body.startsWith("\uFEFF"));
        expect(fieldText(typed).split("\n")[at]).toBe(TYPED);
      }),
      propertyRuns,
    );
  });

  it.each([
    ["One\r\nTwo", "One\nNew\nTwo", "One\r\nNew\r\nTwo"],
    ["One\r\nTwo", "One\nTwo\nNew", "One\r\nTwo\r\nNew"],
    ["One\nTwo\r\nThree", "One\nThree", "One\nThree"],
    ["a\nb\r\nc", "x\na\nb\nc", "x\r\na\nb\r\nc"],
    ["a\r\nb\nc\r\nd", "b\nc\nd", "b\nc\r\nd"],
    ["\uFEFFOne", "", "\uFEFF"],
    ["", "One\nTwo", "One\nTwo"],
  ])("%j typed as %j is %j", (note, typed, want) => {
    expect(typedBody(note, typed)).toBe(want);
  });
});
