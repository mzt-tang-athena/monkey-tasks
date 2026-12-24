import { readsAs } from "@/lib/journal/bullet";

export type BlockKey = { time: string; raw: string };

export type BlockAddress = {
  above: BlockKey[];
  block: BlockKey;
  below: BlockKey[];
};

function keyOf({ time, raw }: BlockKey): BlockKey {
  return { time, raw };
}

export function addressOf(
  blocks: readonly BlockKey[],
  ordinal: number,
): BlockAddress | null {
  const block = blocks[ordinal];
  if (block == null) {
    return null;
  }
  return {
    above: blocks.slice(0, ordinal).map(keyOf),
    block: keyOf(block),
    below: blocks.slice(ordinal + 1).map(keyOf),
  };
}

function placesOf(blocks: readonly BlockKey[], raw: string): number[] {
  return blocks.flatMap((block, index) => (block.raw === raw ? [index] : []));
}

export function findBlock(
  blocks: readonly BlockKey[],
  at: BlockAddress,
): number | null {
  const seen = [...at.above, at.block, ...at.below];
  const twins = placesOf(blocks, at.block.raw);
  if (twins.length === 1 && placesOf(seen, at.block.raw).length === 1) {
    return twins[0];
  }
  const ordinal = at.above.length;
  const { moved, tied } = match(seen, blocks);
  const found = moved.get(ordinal);
  if (
    found == null ||
    tied.has(ordinal) ||
    (twins.length > 0 && !twins.includes(found))
  ) {
    return null;
  }
  return found;
}

type Match = { moved: Map<number, number>; tied: Set<number> };

/**
 * Where each block the layout held sits now. A block is the one with
 * the same lines, so an edit to it still finds it. A block another app
 * edited reads differently, so the blocks left over between two found
 * ones pair by their time. Whatever is left is new to the note.
 */
export function remap(
  before: readonly BlockKey[],
  after: readonly BlockKey[],
): Map<number, number> {
  return match(before, after).moved;
}

function match(before: readonly BlockKey[], after: readonly BlockKey[]): Match {
  const raws = before.map((block) => block.raw);
  const now = after.map((block) => block.raw);
  const found: Match = { moved: new Map(), tied: new Set() };
  let start: [number, number] = [0, 0];
  const bounds: [number, number][] = [
    ...commonRun(raws, now),
    [raws.length, now.length],
  ];
  for (const [oldAt, newAt] of bounds) {
    pairByTimeThenSharedLines(before, after, start, [oldAt, newAt], found);
    if (oldAt < raws.length) {
      found.moved.set(oldAt, newAt);
    }
    start = [oldAt + 1, newAt + 1];
  }
  return found;
}

function bulletsOfRaw(raw: string): string[] {
  return raw
    .split("\n")
    .slice(1)
    .map((line) => readsAs(line.slice(2)));
}

function sharedLines(before: string, after: string): number {
  const left = new Map<string, number>();
  for (const line of bulletsOfRaw(before)) {
    left.set(line, (left.get(line) ?? 0) + 1);
  }
  let shared = 0;
  for (const line of bulletsOfRaw(after)) {
    const count = left.get(line) ?? 0;
    if (count > 0) {
      left.set(line, count - 1);
      shared += 1;
    }
  }
  return shared;
}

function pairByTimeThenSharedLines(
  before: readonly BlockKey[],
  after: readonly BlockKey[],
  start: [number, number],
  end: [number, number],
  { moved, tied }: Match,
): void {
  const pairs: { old: number; now: number; shared: number }[] = [];
  for (let old = start[0]; old < end[0]; old += 1) {
    for (let now = start[1]; now < end[1]; now += 1) {
      if (after[now].time === before[old].time) {
        pairs.push({
          old,
          now,
          shared: sharedLines(before[old].raw, after[now].raw),
        });
      }
    }
  }
  pairs.sort((a, b) => b.shared - a.shared || a.old - b.old || a.now - b.now);
  const taken = new Set<number>();
  const open = (pair: (typeof pairs)[number]) => !moved.has(pair.old) && !taken.has(pair.now);
  for (const pair of pairs) {
    if (!open(pair)) {
      continue;
    }
    const rival = pairs.some(
      (other) =>
        other !== pair &&
        other.shared === pair.shared &&
        (other.old === pair.old || other.now === pair.now) &&
        open(other),
    );
    if (rival) {
      tied.add(pair.old);
    }
    taken.add(pair.now);
    moved.set(pair.old, pair.now);
  }
}

/** The pairs of equal lines that keep the longest run in order. */
function commonRun(before: string[], after: string[]): [number, number][] {
  const width = after.length + 1;
  const common: number[] = new Array((before.length + 1) * width).fill(0);
  for (let row = before.length - 1; row >= 0; row -= 1) {
    for (let column = after.length - 1; column >= 0; column -= 1) {
      common[row * width + column] =
        before[row] === after[column]
          ? common[(row + 1) * width + column + 1] + 1
          : Math.max(
              common[(row + 1) * width + column],
              common[row * width + column + 1],
            );
    }
  }
  const pairs: [number, number][] = [];
  let row = 0;
  let column = 0;
  while (row < before.length && column < after.length) {
    if (before[row] === after[column]) {
      pairs.push([row, column]);
      row += 1;
      column += 1;
    } else if (
      common[(row + 1) * width + column] >= common[row * width + column + 1]
    ) {
      row += 1;
    } else {
      column += 1;
    }
  }
  return pairs;
}
