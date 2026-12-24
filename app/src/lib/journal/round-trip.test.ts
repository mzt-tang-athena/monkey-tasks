import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { createMemoryVault, MEMORY_ROOT } from "@/lib/vault/adapters/memory";
import {
  linesWithEndings,
  noteArb,
  propertyRuns,
  TYPED,
  type Note,
} from "@/testing/note-arbitraries";
import { dailyPath, editNote, readDailyNote } from "./daily-note";
import { bulletText } from "@/lib/journal/bullet";
import { parseDailyNote, type JournalBlock } from "./format";
import { editOf, landing, openBlock, openNew, settled, typed, type EditorState } from "./writing";

const DAY = "2026-12-24";
const PATH = dailyPath(DAY);

type Row = { line: string; from: number | null };

type FieldOp =
  | { kind: "delete"; at: number }
  | { kind: "replace"; at: number; text: string }
  | { kind: "insert"; at: number; text: string }
  | { kind: "blank"; at: number; line: string }
  | { kind: "pad"; at: number; left: string; right: string };

type Line = { line: string; ending: string };

const typedText = fc
  .tuple(
    fc.constantFrom("", "", "- ", "  "),
    fc.constantFrom("new", "café", "cafe\u0301", "🍜", "[[oatmeal]] #food", "- dash"),
  )
  .map(([lead, words]) => `${lead}${TYPED} ${words}`);

const fieldOp: fc.Arbitrary<FieldOp> = fc.oneof(
  fc.record({ kind: fc.constant("delete" as const), at: fc.nat() }),
  fc.record({ kind: fc.constant("replace" as const), at: fc.nat(), text: typedText }),
  fc.record({ kind: fc.constant("insert" as const), at: fc.nat(), text: typedText }),
  fc.record({
    kind: fc.constant("blank" as const),
    at: fc.nat(),
    line: fc.constantFrom("", " ", "\t"),
  }),
  fc.record({
    kind: fc.constant("pad" as const),
    at: fc.nat(),
    left: fc.constantFrom("", " ", "\t"),
    right: fc.constantFrom("", " ", "  "),
  }),
);

const blockEdit = fc.record({
  pick: fc.nat(),
  ops: fc.array(fieldOp, { minLength: 1, maxLength: 5 }),
});

function applyOps(start: Row[], ops: FieldOp[]): Row[] {
  let rows = start;
  ops.forEach((op, index) => {
    const tag = (text: string) => text.replace(TYPED, `${TYPED}${index}`);
    if (op.kind === "insert" || op.kind === "blank") {
      const at = op.at % (rows.length + 1);
      const row: Row = { line: op.kind === "insert" ? tag(op.text) : op.line, from: null };
      rows = [...rows.slice(0, at), row, ...rows.slice(at)];
      return;
    }
    if (rows.length === 0) {
      return;
    }
    const at = op.at % rows.length;
    const row = rows[at];
    const next: Row[] =
      op.kind === "delete"
        ? []
        : op.kind === "replace"
          ? [{ line: tag(op.text), from: null }]
          : [{ ...row, line: `${op.left}${row.line}${op.right}` }];
    rows = [...rows.slice(0, at), ...next, ...rows.slice(at + 1)];
  });
  return rows;
}

function seeded(text: string) {
  return createMemoryVault({ [PATH]: text });
}

type Vault = ReturnType<typeof seeded>;

async function save(vault: Vault, state: EditorState, base: string) {
  const edit = editOf(state, "23:58", parseDailyNote(base));
  if (edit == null) {
    return null;
  }
  const result = await editNote(vault, MEMORY_ROOT, { day: DAY, base, edit });
  return { edit, outcome: result.outcome, file: vault.hooks.read(PATH) ?? "" };
}

function readAs(blocks: JournalBlock[]) {
  return blocks.map((block) => ({
    time: block.time,
    bullets: block.entries.map((entry) => entry.text),
  }));
}

function joined(lines: Line[]): string {
  return lines.map((entry) => entry.line + entry.ending).join("");
}

const FRAME = /^(\s*-\s+)(.*?)(\s*)$/;

function framed(raw: string | undefined, typedLine: string): string {
  const text = bulletText(typedLine);
  const frame = raw == null ? null : FRAME.exec(raw);
  return frame == null ? `- ${text}` : `${frame[1]}${text}${frame[3]}`;
}

function fieldBullets(rows: Row[]): Row[] {
  return rows.filter((row) => bulletText(row.line) !== "");
}

function plannedLines(raw: Line[], rows: Row[], eol: string): Line[] {
  const items: Line[] = [];
  let gone: number[] = [];
  let typedRun: Row[] = [];
  let next = 0;
  const flush = () => {
    typedRun.forEach((row, index) => {
      const replaced = gone[index];
      items.push({ line: framed(raw[replaced]?.line, row.line), ending: eol });
    });
    typedRun = [];
    gone = [];
  };
  for (const row of fieldBullets(rows)) {
    if (row.from == null) {
      typedRun.push(row);
      continue;
    }
    for (; next < row.from; next += 1) {
      gone.push(next);
    }
    flush();
    next = row.from + 1;
    items.push(raw[row.from]);
  }
  for (; next < raw.length; next += 1) {
    gone.push(next);
  }
  flush();
  return items;
}

function expectedText(note: Note, ordinal: number, rows: Row[]): string {
  const lines = linesWithEndings(note.text);
  const eol = note.text.includes("\r\n") ? "\r\n" : "\n";
  const first = note.timeLines[ordinal];
  const count = note.blocks[ordinal].bullets.length;
  const last = first + count;
  const atEof = lines[last].ending === "";
  const items = plannedLines(lines.slice(first + 1, last + 1), rows, eol).map(
    (item, index, all) => ({
      line: item.line,
      ending: atEof && index === all.length - 1 ? "" : item.ending === "" ? eol : item.ending,
    }),
  );
  const time = lines[first];
  const timeEnding = time.ending === "" && items.length > 0 ? eol : time.ending;
  return (
    joined(lines.slice(0, first)) +
    time.line +
    timeEnding +
    joined(items) +
    joined(lines.slice(last + 1))
  );
}

function ambiguous(texts: string[], rows: Row[]): boolean {
  const kept = new Set(rows.flatMap((row) => (row.from == null ? [] : [row.from])));
  return texts.some((text, index) =>
    texts.some((other, at) => at !== index && other === text && kept.has(at) !== kept.has(index)),
  );
}

function whitespace(text: string): boolean {
  return /^\s*$/.test(text);
}

function removedOnly(before: string, after: string, from: number, to: number): boolean {
  for (let start = from; start >= 0 && whitespace(before.slice(start, from)); start -= 1) {
    for (let end = to; end <= before.length && whitespace(before.slice(to, end)); end += 1) {
      if (before.slice(0, start) + before.slice(end) === after) {
        return true;
      }
    }
  }
  return false;
}

function insertedOnly(before: string, after: string, lines: string[]): boolean {
  const size = after.length - before.length;
  for (let cut = 0; cut <= before.length; cut += 1) {
    if (after.slice(0, cut) !== before.slice(0, cut) || after.slice(cut + size) !== before.slice(cut)) {
      continue;
    }
    const added = after
      .slice(cut, cut + size)
      .split(/\r\n|\n/)
      .map((line) => line.trim())
      .filter((line) => line !== "");
    if (added.join("\n") === lines.join("\n")) {
      return true;
    }
  }
  return false;
}

describe("a journal note round trip", () => {
  it("reads the blocks the note holds and none from the frontmatter", async () => {
    await fc.assert(
      fc.property(noteArb, (note) => {
        expect(readAs(parseDailyNote(note.text))).toEqual(note.blocks);
      }),
      propertyRuns,
    );
  });

  it("writes nothing when a block is opened and saved unchanged", async () => {
    await fc.assert(
      fc.asyncProperty(noteArb, async (note) => {
        const vault = seeded(note.text);
        const text = await readDailyNote(vault, MEMORY_ROOT, DAY);
        const blocks = parseDailyNote(text);
        for (const ordinal of blocks.keys()) {
          const saved = await save(vault, openBlock(blocks, ordinal), text);
          expect(saved?.outcome ?? "unchanged").toBe("unchanged");
          expect(vault.hooks.read(PATH)).toBe(note.text);
        }
      }),
      propertyRuns,
    );
  });

  it("changes only the edited block's lines, and a kept line keeps its bytes", async () => {
    await fc.assert(
      fc.asyncProperty(
        noteArb.filter((note) => note.blocks.some((block) => block.bullets.length > 0)),
        blockEdit,
        async (note, { pick, ops }) => {
          const filled = note.blocks.flatMap((block, index) => (block.bullets.length > 0 ? [index] : []));
          const ordinal = filled[pick % filled.length];
          const vault = seeded(note.text);
          const block = parseDailyNote(note.text)[ordinal];
          const texts = block.entries.map((entry) => entry.text);
          const rows = applyOps(
            texts.map((line, from) => ({ line, from })),
            ops,
          );
          const opened = openBlock(parseDailyNote(note.text), ordinal);
          const state = { ...opened, text: rows.map((row) => row.line).join("\n") };
          const saved = await save(vault, state, note.text);
          if (saved == null) {
            return;
          }
          const want = fieldBullets(rows).map((row) =>
            row.from == null ? bulletText(row.line) : texts[row.from],
          );
          const others = note.blocks.filter((_block, index) => index !== ordinal);
          const lines = linesWithEndings(note.text);
          const first = note.timeLines[ordinal];
          const last = first + texts.length;
          const start = lines.slice(0, first).reduce((at, line) => at + line.line.length + line.ending.length, 0);
          const end = start + joined(lines.slice(first, last)).length + lines[last].line.length;
          if (want.length === 0) {
            expect(readAs(parseDailyNote(saved.file))).toEqual(others);
            expect(removedOnly(note.text, saved.file, start, end)).toBe(true);
            return;
          }
          const page = readAs(parseDailyNote(saved.file));
          expect(page[ordinal]).toEqual({ time: note.blocks[ordinal].time, bullets: want });
          expect(page.filter((_block, index) => index !== ordinal)).toEqual(others);
          expect(saved.file.startsWith(note.text.slice(0, start + lines[first].line.length))).toBe(true);
          expect(saved.file.endsWith(note.text.slice(end + lines[last].ending.length))).toBe(true);
          if (ambiguous(texts, rows)) {
            const raw = new Set(lines.slice(first + 1, last + 1).map((line) => line.line));
            const written = linesWithEndings(saved.file.slice(start)).slice(1, 1 + want.length);
            expect(written.filter((line) => !line.line.includes(TYPED) && !raw.has(line.line))).toEqual([]);
          } else {
            expect(saved.file).toBe(expectedText(note, ordinal, rows));
          }
          const landed = landing(state.target, saved.edit, saved.file, note.blocks.length, saved.outcome === "written");
          const again = settled(state, landed, saved.edit, saved.file);
          const second = await save(vault, again, saved.file);
          expect(second?.outcome ?? "unchanged").toBe("unchanged");
          expect(vault.hooks.read(PATH)).toBe(saved.file);
        },
      ),
      propertyRuns,
    );
  });

  it("merges a session's edit into a note another app renormalized", async () => {
    await fc.assert(
      fc.asyncProperty(
        noteArb.filter((note) => note.blocks.some((block) => block.bullets.length > 0)),
        blockEdit,
        fc.constantFrom<"NFC" | "NFD">("NFC", "NFD"),
        async (note, { pick, ops }, form) => {
          const other = form === "NFC" ? "NFD" : "NFC";
          const shown = note.text.normalize(form);
          const disk = note.text.normalize(other);
          const filled = note.blocks.flatMap((block, index) => (block.bullets.length > 0 ? [index] : []));
          const ordinal = filled[pick % filled.length];
          const block = parseDailyNote(shown)[ordinal];
          const texts = block.entries.map((entry) => entry.text);
          const rows = applyOps(
            texts.map((line, from) => ({ line, from })),
            ops,
          );
          const state = { ...openBlock(parseDailyNote(shown), ordinal), text: rows.map((row) => row.line).join("\n") };
          const vault = seeded(disk);
          const saved = await save(vault, state, disk);
          if (saved == null) {
            return;
          }
          const want = fieldBullets(rows).map((row) =>
            row.from == null ? bulletText(row.line) : texts[row.from],
          );
          const page = readAs(parseDailyNote(saved.file)).map((read) => ({
            time: read.time,
            bullets: read.bullets.map((bullet) => bullet.normalize(form)),
          }));
          const expected = note.blocks
            .map((read) => ({ time: read.time, bullets: read.bullets.map((bullet) => bullet.normalize(form)) }))
            .flatMap((read, index) =>
              index !== ordinal
                ? [read]
                : want.length === 0
                  ? []
                  : [{ ...read, bullets: want.map((bullet) => bullet.normalize(form)) }],
            );
          expect(page).toEqual(expected);
          const lines = linesWithEndings(disk);
          const first = note.timeLines[ordinal];
          const last = first + texts.length;
          const before = joined(lines.slice(0, first)) + lines[first].line;
          const after = joined(lines.slice(last + 1));
          const raw = new Set(lines.slice(first + 1, last + 1).map((line) => line.line));
          if (want.length > 0) {
            expect(saved.file.startsWith(before)).toBe(true);
            expect(saved.file.endsWith(after)).toBe(true);
            const written = linesWithEndings(saved.file.slice(before.length)).slice(1, 1 + want.length);
            expect(written.filter((line) => !line.line.includes(TYPED) && !raw.has(line.line))).toEqual([]);
          }
        },
      ),
      propertyRuns,
    );
  });

  it("appends a new block and keeps every byte around it", async () => {
    await fc.assert(
      fc.asyncProperty(
        noteArb,
        fc.array(typedText, { minLength: 1, maxLength: 3 }),
        async (note, typedLines) => {
          const vault = seeded(note.text);
          const field = typedLines.map((line, index) => line.replace(TYPED, `${TYPED}${index}`));
          const state = typed(openNew(null), field.join("\n"), "23:58");
          const saved = await save(vault, state, note.text);
          expect(saved?.outcome).toBe("written");
          const bullets = field.map(bulletText);
          expect(readAs(parseDailyNote(saved?.file ?? ""))).toEqual([
            ...note.blocks,
            { time: "23:58", bullets },
          ]);
          expect(
            insertedOnly(note.text, saved?.file ?? "", ["23:58", ...bullets.map((bullet) => `- ${bullet}`)]),
          ).toBe(true);
        },
      ),
      propertyRuns,
    );
  });
});
