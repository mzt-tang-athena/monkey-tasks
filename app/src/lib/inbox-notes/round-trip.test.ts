import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { createMemoryVault, MEMORY_ROOT } from "@/lib/vault/adapters/memory";
import {
  linesWithEndings,
  noteArb,
  propertyRuns,
  TYPED,
} from "@/testing/note-arbitraries";
import { plainBody, splitNote, toInboxNote } from "./model";
import { saveInboxNote } from "./read-inbox";

const PATH = "Inbox/202612241200.md";
const URI = `${MEMORY_ROOT}/${PATH}`;

type Line = { line: string; ending: string };

function joined(lines: Line[]): string {
  return lines.map((entry) => entry.line + entry.ending).join("");
}

const bodyEdit = fc.record({
  at: fc.nat(),
  text: fc.constantFrom("new", "café", "cafe\u0301", "- [ ] 🍜", "  - nested"),
  insert: fc.boolean(),
});

describe("an inbox note round trip", () => {
  it("splits the frontmatter the note holds and joins back to the same bytes", async () => {
    await fc.assert(
      fc.property(noteArb, (note) => {
        const parts = splitNote(note.text);
        expect(parts.head).toBe(note.head);
        expect(parts.head + parts.body).toBe(note.text);
      }),
      propertyRuns,
    );
  });

  it("shows no frontmatter line in the card's text", async () => {
    await fc.assert(
      fc.property(noteArb, (note) => {
        const card = toInboxNote({ uri: URI, fileName: "202612241200.md" }, note.text);
        expect(card.text).toBe(plainBody(note.text.slice(note.head.length)));
      }),
      propertyRuns,
    );
  });

  it("writes an edited body line and keeps every other line's bytes", async () => {
    await fc.assert(
      fc.asyncProperty(noteArb, bodyEdit, async (note, edit) => {
        const vault = createMemoryVault({ [PATH]: note.text });
        const opened = vault.hooks.read(PATH) ?? "";
        const eol = opened.includes("\r\n") ? "\r\n" : "\n";
        const typedLine = `${TYPED} ${edit.text}`;
        const headCount = linesWithEndings(note.head).length;
        const { head, body } = splitNote(opened);
        const edited = (lines: Line[], at: number, joint: (index: number) => string) => {
          if (!edit.insert && at < lines.length) {
            return lines.map((line, index) => (index === at ? { ...line, line: typedLine } : line));
          }
          const next = lines.map((line, index) =>
            index === at - 1 && line.ending === "" ? { ...line, ending: joint(index) } : line,
          );
          next.splice(at, 0, { line: typedLine, ending: at < lines.length ? "\n" : "" });
          return next;
        };
        const bodyLines = linesWithEndings(body);
        const at = edit.at % (bodyLines.length + 1);
        const nextBody = joined(edited(bodyLines, at, () => "\n"));
        const want = joined(
          edited(linesWithEndings(opened), headCount + at, (index) => (index < headCount ? eol : "\n")),
        );
        const written = await saveInboxNote(vault, { uri: URI, head, body: nextBody, expected: opened });
        expect(written).toBe(want);
        expect(vault.hooks.read(PATH)).toBe(want);
      }),
      propertyRuns,
    );
  });
});
