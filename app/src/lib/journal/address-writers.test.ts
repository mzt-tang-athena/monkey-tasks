import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { addressOf, findBlock } from "@/lib/journal/address";
import { parseDailyNote } from "@/lib/journal/format";
import { propertyRuns } from "@/testing/note-arbitraries";

type Lines = { time: string; bullets: string[] };
type Tracked = Lines & { id: number; lineage: Set<number> };

const times = ["9:00", "9:00", "9:00", "10:00"];
const words = ["a", "b", "c", "caf\u00e9", "tea"];
const bulletsArb = fc.array(fc.constantFrom(...words), { maxLength: 3 });
const pageArb = fc.array(fc.record({ time: fc.constantFrom(...times), bullets: bulletsArb }), {
  minLength: 1,
  maxLength: 6,
});

type Op =
  | { k: "edit"; at: number; how: number; word: string }
  | { k: "move"; from: number; to: number }
  | { k: "insert"; at: number; time: string; bullets: string[] }
  | { k: "copy"; from: number; at: number; variant: number }
  | { k: "delete"; at: number }
  | { k: "split"; at: number; time: string | null }
  | { k: "merge"; at: number }
  | { k: "nfd" }
  | { k: "retime"; at: number; time: string };

const opArb: fc.Arbitrary<Op> = fc.oneof(
  fc.record({ k: fc.constant("edit" as const), at: fc.nat(), how: fc.nat(2), word: fc.constantFrom(...words) }),
  fc.record({ k: fc.constant("move" as const), from: fc.nat(), to: fc.nat() }),
  fc.record({ k: fc.constant("insert" as const), at: fc.nat(), time: fc.constantFrom(...times), bullets: bulletsArb }),
  fc.record({ k: fc.constant("copy" as const), from: fc.nat(), at: fc.nat(), variant: fc.nat(2) }),
  fc.record({ k: fc.constant("delete" as const), at: fc.nat() }),
  fc.record({ k: fc.constant("split" as const), at: fc.nat(), time: fc.option(fc.constantFrom(...times), { nil: null }) }),
  fc.record({ k: fc.constant("merge" as const), at: fc.nat() }),
  fc.record({ k: fc.constant("nfd" as const) }),
  fc.record({ k: fc.constant("retime" as const), at: fc.nat(), time: fc.constantFrom(...times, "11:00") }),
);

function applyAll(start: Tracked[], ops: readonly Op[]): Tracked[] {
  let fresh = 1000;
  const born = (time: string, bullets: string[], lineage: Iterable<number> = []): Tracked => {
    fresh += 1;
    return { id: fresh, lineage: new Set([fresh, ...lineage]), time, bullets };
  };
  let blocks = start;
  for (const op of ops) {
    const out = blocks.map((block) => ({ ...block, bullets: [...block.bullets] }));
    const n = out.length;
    if (op.k === "edit" && n > 0) {
      const block = out[op.at % n];
      block.bullets = op.how === 0 ? [...block.bullets, op.word] : op.how === 1 ? block.bullets.slice(1) : [op.word];
    } else if (op.k === "move" && n > 0) {
      const [moved] = out.splice(op.from % n, 1);
      out.splice(op.to % (out.length + 1), 0, moved);
    } else if (op.k === "insert") {
      out.splice(op.at % (n + 1), 0, born(op.time, op.bullets));
    } else if (op.k === "copy" && n > 0) {
      const from = out[op.from % n];
      const bullets = op.variant === 0 ? [...from.bullets] : op.variant === 1 ? [...from.bullets, "x"] : from.bullets.slice(0, -1);
      out.splice(op.at % (n + 1), 0, born(from.time, bullets));
    } else if (op.k === "delete" && n > 0) {
      out.splice(op.at % n, 1);
    } else if (op.k === "split" && n > 0) {
      const at = op.at % n;
      const block = out[at];
      const cut = Math.floor(block.bullets.length / 2);
      const tail = born(op.time ?? block.time, block.bullets.slice(cut), block.lineage);
      out.splice(at, 1, { ...block, bullets: block.bullets.slice(0, cut), lineage: new Set([...block.lineage, tail.id]) }, tail);
    } else if (op.k === "merge" && n > 1) {
      const at = op.at % (n - 1);
      const [first, second] = [out[at], out[at + 1]];
      out.splice(at, 2, {
        ...first,
        lineage: new Set([...first.lineage, ...second.lineage]),
        bullets: [...first.bullets, ...second.bullets],
      });
    } else if (op.k === "nfd") {
      out.forEach((block) => {
        block.bullets = block.bullets.map((line) => line.normalize("NFD"));
      });
    } else if (op.k === "retime" && n > 0) {
      out[op.at % n].time = op.time;
    }
    blocks = out;
  }
  return blocks;
}

function render(blocks: readonly Lines[], eol: string, frontmatter: boolean, bom: boolean): string {
  const body = blocks.map((block) => [block.time, ...block.bullets.map((line) => `- ${line}`)].join(eol)).join(eol + eol);
  const head = frontmatter ? `---${eol}date: 2026-12-25${eol}---${eol}` : "";
  return `${bom ? "\uFEFF" : ""}${head}${body}${eol}`;
}

const nfc = (block: Lines) => block.bullets.map((line) => line.normalize("NFC"));
const readAs = (block: Lines) => [block.time, ...nfc(block)].join("\n");

function sharedLines(a: Lines, b: Lines): number {
  const left = nfc(a);
  return nfc(b).filter((line) => {
    const at = left.indexOf(line);
    return at >= 0 && left.splice(at, 1).length === 1;
  }).length;
}

function linesApart(from: Lines, to: Lines): number {
  return (from.time === to.time ? 0 : 1) + from.bullets.length + to.bullets.length - 2 * sharedLines(from, to);
}

function nearestRewrite(page: readonly Tracked[], target: Tracked, now: readonly Tracked[], picked: number): boolean {
  const pick = now[picked];
  if (pick.time !== target.time || sharedLines(target, pick) === 0) {
    return false;
  }
  const apart = linesApart(target, pick);
  const explained = new Set(page.filter((block) => block !== target).map(readAs));
  const kept = new Set(now.map(readAs));
  const nearerInNote = now.some(
    (block, index) => index !== picked && !explained.has(readAs(block)) && linesApart(target, block) <= apart,
  );
  const nearerOnPage = page.some(
    (block) => block !== target && !kept.has(readAs(block)) && linesApart(block, pick) <= apart,
  );
  return !nearerInNote && !nearerOnPage;
}

function wrongBlock(page: Tracked[], ordinal: number, ops: readonly Op[], form: [boolean, boolean, boolean]): string | null {
  const now = applyAll(page, ops);
  const [crlf, frontmatter, bom] = form;
  const note = parseDailyNote(render(now, crlf ? "\r\n" : "\n", frontmatter, bom));
  const seen = parseDailyNote(render(page, "\n", false, false));
  const found = findBlock(note, addressOf(seen, ordinal)!);
  if (found == null) {
    return null;
  }
  const target = page[ordinal];
  const pick = now[found];
  const ownLine = [...pick.lineage].some((id) => target.lineage.has(id));
  if (ownLine || note[found].raw === seen[ordinal].raw || nearestRewrite(page, target, now, found)) {
    return null;
  }
  return `${JSON.stringify(seen[ordinal].raw)} became ${JSON.stringify(note[found].raw)}`;
}

describe("a block address under outside writers in any order", () => {
  const form = fc.tuple(fc.boolean(), fc.boolean(), fc.boolean());
  const histories: [string, fc.Arbitrary<Op[]>][] = [
    ["one edit", fc.array(opArb, { maxLength: 1 })],
    ["up to four edits", fc.array(opArb, { maxLength: 4 })],
    ["up to four edits, no split or merge", fc.array(opArb.filter((op) => op.k !== "split" && op.k !== "merge"), { maxLength: 4 })],
  ];
  for (const [name, history] of histories) {
    it(`names its own block, the nearest rewrite of it, or none, after ${name}`, async () => {
      await fc.assert(
        fc.property(pageArb, history, fc.nat(), form, (lines, ops, pick, shape) => {
          const page = lines.map((block, id) => ({ ...block, id, lineage: new Set([id]) }));
          expect(wrongBlock(page, pick % page.length, ops, shape)).toBeNull();
        }),
        propertyRuns,
      );
    });
  }
});
