import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { addressOf, findBlock } from "@/lib/journal/address";
import { parseDailyNote } from "@/lib/journal/format";
import { propertyRuns } from "@/testing/note-arbitraries";

type Lines = { time: string; bullets: string[] };
type Tracked = Lines & { id: number; lineage: Set<number> };

const words = ["a", "b", "c", "caf\u00e9", "tea"];
const times = ["9:00", "9:00", "9:00", "10:00"];
const retimes = ["9:00", "10:00", "11:00"];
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
  fc.record({ k: fc.constant("retime" as const), at: fc.nat(), time: fc.constantFrom(...retimes) }),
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

type Candidate = { time: string; bullets: string[]; fromTarget: boolean };

const exactKey = (block: Lines) => [block.time, ...block.bullets].join("\u0001");
const nfcKey = (block: Lines) => [block.time, ...block.bullets.map((line) => line.normalize("NFC"))].join("\u0001");
const stateKey = (state: readonly Candidate[]) =>
  state.map((block) => `${exactKey(block)}${block.fromTarget ? "!" : ""}`).join("\u0002");

function without<T>(list: readonly T[], at: number): T[] {
  return [...list.slice(0, at), ...list.slice(at + 1)];
}

function placed<T>(list: readonly T[], at: number, item: T): T[] {
  return [...list.slice(0, at), item, ...list.slice(at)];
}

function linesPool(lists: readonly string[][]): string[][] {
  const pool = new Map<string, string[]>([["", []]]);
  for (const list of lists) {
    for (let from = 0; from <= list.length; from += 1) {
      for (let to = from; to <= Math.min(list.length, from + 3); to += 1) {
        const part = list.slice(from, to);
        if (part.every((line) => words.includes(line))) {
          pool.set(part.join("\u0001"), part);
        }
      }
    }
  }
  return [...pool.values()];
}

function oneOutsideStep(state: readonly Candidate[], pool: readonly string[][]): Candidate[][] {
  const out: Candidate[][] = [];
  const vocabulary = [...words, "x"];
  const withBlock = (at: number, block: Candidate) => state.map((each, index) => (index === at ? block : each));
  state.forEach((block, at) => {
    const lines = block.bullets;
    for (const word of vocabulary) {
      out.push(withBlock(at, { ...block, bullets: [...lines, word] }));
      out.push(withBlock(at, { ...block, bullets: [word] }));
      for (let line = 0; line <= lines.length; line += 1) {
        out.push(withBlock(at, { ...block, bullets: placed(lines, line, word) }));
        if (line < lines.length && lines[line] !== word) {
          out.push(withBlock(at, { ...block, bullets: lines.map((each, index) => (index === line ? word : each)) }));
        }
      }
    }
    lines.forEach((line, from) => {
      out.push(withBlock(at, { ...block, bullets: without(lines, from) }));
      for (let to = 0; to < lines.length; to += 1) {
        if (to !== from) {
          out.push(withBlock(at, { ...block, bullets: placed(without(lines, from), to, line) }));
        }
      }
    });
    for (const time of retimes) {
      if (time !== block.time) {
        out.push(withBlock(at, { ...block, time }));
      }
    }
    out.push(without(state, at));
    for (const time of [null, "9:00", "10:00"]) {
      const cut = Math.floor(lines.length / 2);
      out.push([
        ...state.slice(0, at),
        { ...block, bullets: lines.slice(0, cut) },
        { ...block, time: time ?? block.time, bullets: lines.slice(cut) },
        ...state.slice(at + 1),
      ]);
    }
    for (let to = 0; to < state.length; to += 1) {
      if (to !== at) {
        out.push(placed(without(state, at), to, block));
      }
    }
    for (let to = 0; to <= state.length; to += 1) {
      for (const bullets of [[...lines], [...lines, "x"], lines.slice(0, -1)]) {
        out.push(placed(state, to, { time: block.time, bullets, fromTarget: false }));
      }
    }
  });
  for (let at = 0; at < state.length - 1; at += 1) {
    const [first, second] = [state[at], state[at + 1]];
    out.push([
      ...state.slice(0, at),
      { time: first.time, bullets: [...first.bullets, ...second.bullets], fromTarget: first.fromTarget || second.fromTarget },
      ...state.slice(at + 2),
    ]);
  }
  out.push(state.map((block) => ({ ...block, bullets: block.bullets.map((line) => line.normalize("NFD")) })));
  for (let at = 0; at <= state.length; at += 1) {
    for (const time of ["9:00", "10:00"]) {
      for (const bullets of pool) {
        out.push(placed(state, at, { time, bullets, fromTarget: false }));
      }
    }
  }
  return out;
}

function stepsAtLeast(state: readonly Candidate[], goal: Map<string, number>): number {
  const have = new Map<string, number>();
  for (const block of state) {
    have.set(nfcKey(block), (have.get(nfcKey(block)) ?? 0) + 1);
  }
  let extra = 0;
  let missing = 0;
  for (const [key, count] of have) {
    extra += Math.max(0, count - (goal.get(key) ?? 0));
  }
  for (const [key, count] of goal) {
    missing += Math.max(0, count - (have.get(key) ?? 0));
  }
  return Math.ceil(Math.max(extra, missing) / 2);
}

function anotherHistoryNames(page: readonly Lines[], ordinal: number, note: readonly Lines[], pick: number, steps: number): boolean {
  const goalKey = note.map(exactKey).join("\u0002");
  const goal = new Map<string, number>();
  for (const block of note) {
    goal.set(nfcKey(block), (goal.get(nfcKey(block)) ?? 0) + 1);
  }
  const pool = linesPool([...page, ...note].map((block) => block.bullets));
  const failed = new Map<string, number>();
  const reaches = (state: readonly Candidate[], left: number): boolean => {
    if (state.length === note.length && state.map(exactKey).join("\u0002") === goalKey && state[pick].fromTarget) {
      return true;
    }
    if (left === 0 || !state.some((block) => block.fromTarget)) {
      return false;
    }
    const key = stateKey(state);
    if ((failed.get(key) ?? -1) >= left) {
      return false;
    }
    const found = oneOutsideStep(state, pool).some(
      (next) => stepsAtLeast(next, goal) <= left - 1 && reaches(next, left - 1),
    );
    if (!found) {
      failed.set(key, left);
    }
    return found;
  };
  const start = page.map((block, index) => ({ ...block, fromTarget: index === ordinal }));
  return Array.from({ length: steps + 1 }, (_unused, depth) => depth).some((depth) => reaches(start, depth));
}

function wrongBlock(page: Tracked[], ordinal: number, ops: readonly Op[], form: readonly boolean[]): string | null {
  const now = applyAll(page, ops);
  const [crlf, frontmatter, bom] = form;
  const note = parseDailyNote(render(now, crlf ? "\r\n" : "\n", frontmatter, bom));
  const seen = parseDailyNote(render(page, "\n", false, false));
  const found = findBlock(note, addressOf(seen, ordinal)!);
  if (found == null) {
    return null;
  }
  const target = page[ordinal];
  const ownLine = [...now[found].lineage].some((id) => target.lineage.has(id));
  if (ownLine || note[found].raw === seen[ordinal].raw || anotherHistoryNames(page, ordinal, now, found, ops.length)) {
    return null;
  }
  return `${JSON.stringify(seen[ordinal].raw)} became ${JSON.stringify(note[found].raw)}`;
}

const noAlternative: [Lines[], Op[], number][] = [
  [[{ time: "9:00", bullets: ["a", "c"] }, { time: "10:00", bullets: ["a", "c", "a"] }], [{ k: "split", at: 203444639, time: "9:00" }, { k: "delete", at: 2074418358 }], 0],
  [[{ time: "10:00", bullets: ["caf\u00e9", "b", "tea"] }, { time: "9:00", bullets: [] }], [{ k: "copy", from: 457122418, at: 852042094, variant: 2 }, { k: "split", at: 2085187977, time: "9:00" }], 0],
  [[{ time: "10:00", bullets: ["b"] }, { time: "10:00", bullets: ["b", "tea", "tea"] }], [{ k: "copy", from: 26, at: 922698905, variant: 1 }, { k: "merge", at: 2013780686 }], 0],
  [[{ time: "9:00", bullets: [] }, { time: "10:00", bullets: ["tea", "a", "caf\u00e9"] }, { time: "9:00", bullets: ["c", "b"] }], [{ k: "insert", at: 1269068712, time: "10:00", bullets: ["tea", "caf\u00e9", "a"] }, { k: "merge", at: 701407507 }], 1],
  [[{ time: "9:00", bullets: [] }, { time: "9:00", bullets: ["b", "caf\u00e9", "a"] }, { time: "9:00", bullets: ["c", "b", "b"] }, { time: "9:00", bullets: ["a", "b"] }, { time: "10:00", bullets: ["b"] }, { time: "10:00", bullets: ["caf\u00e9"] }], [{ k: "merge", at: 22801801 }, { k: "insert", at: 496329482, time: "9:00", bullets: ["c"] }], 2],
  [[{ time: "9:00", bullets: ["caf\u00e9", "a"] }, { time: "9:00", bullets: ["c", "caf\u00e9"] }, { time: "9:00", bullets: ["caf\u00e9", "tea"] }], [{ k: "insert", at: 2099882605, time: "9:00", bullets: ["b", "caf\u00e9", "c"] }, { k: "merge", at: 876887336 }], 1],
  [[{ time: "9:00", bullets: ["b", "tea"] }, { time: "9:00", bullets: ["tea", "b", "a"] }, { time: "9:00", bullets: ["caf\u00e9"] }], [{ k: "delete", at: 381849366 }, { k: "insert", at: 317540895, time: "9:00", bullets: ["tea", "c", "a"] }], 0],
  [[{ time: "9:00", bullets: ["caf\u00e9", "c"] }, { time: "9:00", bullets: ["c", "a", "caf\u00e9"] }, { time: "9:00", bullets: [] }, { time: "9:00", bullets: [] }, { time: "9:00", bullets: ["tea"] }], [{ k: "split", at: 210749356, time: "9:00" }, { k: "edit", at: 1439535708, how: 2, word: "tea" }], 0],
  [[{ time: "9:00", bullets: [] }, { time: "9:00", bullets: ["c"] }, { time: "9:00", bullets: ["caf\u00e9", "a"] }, { time: "9:00", bullets: [] }, { time: "9:00", bullets: ["a", "tea"] }], [{ k: "edit", at: 2004828986, how: 2, word: "a" }, { k: "edit", at: 1572163517, how: 2, word: "b" }], 2],
  [[{ time: "9:00", bullets: ["b"] }, { time: "10:00", bullets: ["tea", "a", "a"] }, { time: "10:00", bullets: ["b", "b", "tea"] }, { time: "10:00", bullets: ["c"] }], [{ k: "delete", at: 1795145553 }, { k: "copy", from: 2147483647, at: 1902417721, variant: 1 }], 1],
];

describe("a block address under outside writers in any order", () => {
  const form = fc.tuple(fc.boolean(), fc.boolean(), fc.boolean());
  const histories: [string, fc.Arbitrary<Op[]>][] = [
    ["one edit", fc.array(opArb, { maxLength: 1 })],
    ["up to two edits", fc.array(opArb, { maxLength: 2 })],
    ["up to two edits, no split or merge", fc.array(opArb.filter((op) => op.k !== "split" && op.k !== "merge"), { maxLength: 2 })],
  ];
  for (const [name, history] of histories) {
    it(`names its own block, one an equally short outside history leaves it on, or none, after ${name}`, async () => {
      await fc.assert(
        fc.property(pageArb, history, fc.nat(), form, (lines, ops, pick, shape) => {
          const page = lines.map((block, id) => ({ ...block, id, lineage: new Set([id]) }));
          expect(wrongBlock(page, pick % page.length, ops, shape)).toBeNull();
        }),
        {
          ...propertyRuns,
          examples: noAlternative.map(([lines, ops, pick]): [Lines[], Op[], number, [boolean, boolean, boolean]] => [
            lines,
            ops,
            pick,
            [false, false, false],
          ]),
        },
      );
    });
  }

  it("names its own block, one an equally short outside history leaves it on, or none, after another app removes or rewrites it and adds a look-alike", async () => {
    const strangerArb = fc.record({
      removal: fc.constantFrom<"delete" | "rewrite">("delete", "rewrite"),
      word: fc.constantFrom(...words),
      at: fc.nat(),
      keep: fc.array(fc.boolean(), { minLength: 3, maxLength: 3 }),
      extra: fc.option(fc.constantFrom(...words), { nil: null }),
    });
    await fc.assert(
      fc.property(pageArb, fc.nat(), strangerArb, form, (lines, pick, stranger, shape) => {
        const page = lines.map((block, id) => ({ ...block, id, lineage: new Set([id]) }));
        const ordinal = pick % page.length;
        const target = page[ordinal];
        const kept = target.bullets.filter((_line, index) => stranger.keep[index]);
        const first: Op =
          stranger.removal === "delete"
            ? { k: "delete", at: ordinal }
            : { k: "edit", at: ordinal, how: 2, word: stranger.word };
        const ops: Op[] = [
          first,
          {
            k: "insert",
            at: stranger.at,
            time: target.time,
            bullets: stranger.extra == null ? kept : [...kept, stranger.extra],
          },
        ];
        expect(wrongBlock(page, ordinal, ops, shape)).toBeNull();
      }),
      propertyRuns,
    );
  });
});
