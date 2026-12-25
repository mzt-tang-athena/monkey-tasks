import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { linesWithEndings, noteArb, propertyRuns } from "@/testing/note-arbitraries";
import { frontmatterSpan, updateProperty } from "./frontmatter";

const withFrontmatter = noteArb.filter((note) => note.head !== "");

describe("a frontmatter property write", () => {
  it("keeps the body's bytes and the other properties' lines", async () => {
    await fc.assert(
      fc.property(
        withFrontmatter,
        fc.constantFrom("status", "title", "tags"),
        fc.constantFrom<string | string[] | null>("done", "Day two", ["a", "b"], null),
        (note, key, value) => {
          const written = updateProperty(note.text, key, value);
          const span = frontmatterSpan(written);
          expect(span).not.toBeNull();
          expect(written.slice(span?.end)).toBe(note.text.slice(note.head.length));
          expect(written.startsWith(note.text.slice(0, note.head.indexOf("---")))).toBe(true);
          const kept = linesWithEndings(note.head)
            .slice(1, -1)
            .map((line) => line.line)
            .filter((line) => !/^(status|title|tags)\s*:/i.test(line) && !/^[ \t]*- /.test(line));
          const after = linesWithEndings(written.slice(0, span?.end)).map((line) => line.line);
          expect(after.filter((line) => kept.includes(line))).toEqual(
            kept.filter((line) => after.includes(line)),
          );
          expect(kept.every((line) => after.includes(line))).toBe(true);
        },
      ),
      propertyRuns,
    );
  });

  it("writes the frontmatter in the note's own line ending", async () => {
    await fc.assert(
      fc.property(
        withFrontmatter.filter((note) => note.shape.endings.every((ending) => ending === note.shape.endings[0])),
        fc.constantFrom<string | string[]>("done", ["a", "b"]),
        (note, value) => {
          const written = updateProperty(note.text, "status", value);
          const head = written.slice(0, frontmatterSpan(written)?.end);
          const endings = linesWithEndings(head)
            .map((line) => line.ending)
            .filter((ending) => ending !== "");
          expect(endings.every((ending) => ending === note.shape.endings[0])).toBe(true);
        },
      ),
      propertyRuns,
    );
  });
});
