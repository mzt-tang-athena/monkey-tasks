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

type Reading = (ordinal: number) => number | null;

function readAsNfc(blocks: readonly BlockKey[]): string[] {
  return blocks.map((block) => block.raw.normalize("NFC"));
}

function sameList(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((raw, index) => raw === b[index]);
}

function without<T>(list: readonly T[], at: number): T[] {
  return [...list.slice(0, at), ...list.slice(at + 1)];
}

function oneLineApart(before: string, after: string): boolean {
  const [timeBefore, ...was] = before.split("\n");
  const [timeAfter, ...now] = after.split("\n");
  if (timeBefore !== timeAfter) {
    return sameList(was, now);
  }
  if (was.length === now.length + 1) {
    return was.some((_line, at) => sameList(without(was, at), now));
  }
  if (now.length === was.length + 1) {
    return now.some((_line, at) => sameList(without(now, at), was));
  }
  if (was.length !== now.length) {
    return false;
  }
  if (was.filter((line, at) => line !== now[at]).length === 1) {
    return true;
  }
  return was.some((line, from) =>
    now.some((_other, to) => {
      const rest = without(was, from);
      return to !== from && sameList([...rest.slice(0, to), line, ...rest.slice(to)], now);
    }),
  );
}

function changeReadings(page: readonly string[], note: readonly string[]): Reading[] {
  const changed = page.flatMap((raw, index) => (raw === note[index] ? [] : [index]));
  if (changed.length !== 1) {
    return [];
  }
  const [at] = changed;
  const followed = oneLineApart(page[at], note[at]);
  return [(ordinal) => (ordinal !== at || followed ? ordinal : null)];
}

function moveReadings(page: readonly string[], note: readonly string[]): Reading[] {
  const readings: Reading[] = [];
  for (let from = 0; from < page.length; from += 1) {
    const rest = without(page, from);
    for (let to = 0; to < page.length; to += 1) {
      const moved = [...rest.slice(0, to), page[from], ...rest.slice(to)];
      if (to !== from && sameList(moved, note)) {
        readings.push((ordinal) => {
          if (ordinal === from) {
            return to;
          }
          const left = ordinal > from ? ordinal - 1 : ordinal;
          return left >= to ? left + 1 : left;
        });
      }
    }
  }
  return readings;
}

function insertReadings(page: readonly string[], note: readonly string[]): Reading[] {
  return note.flatMap((_raw, at): Reading[] =>
    sameList(without(note, at), page) ? [(ordinal) => (ordinal < at ? ordinal : ordinal + 1)] : [],
  );
}

function deleteReadings(page: readonly string[], note: readonly string[]): Reading[] {
  return page.flatMap((_raw, at): Reading[] =>
    sameList(without(page, at), note)
      ? [(ordinal) => (ordinal === at ? null : ordinal < at ? ordinal : ordinal - 1)]
      : [],
  );
}

function oneOutsideOp(page: readonly string[], note: readonly string[]): Reading[] {
  if (sameList(page, note)) {
    return [(ordinal) => ordinal];
  }
  if (note.length === page.length) {
    return [...changeReadings(page, note), ...moveReadings(page, note)];
  }
  if (note.length === page.length + 1) {
    return insertReadings(page, note);
  }
  if (note.length === page.length - 1) {
    return deleteReadings(page, note);
  }
  return [];
}

export function findBlock(
  blocks: readonly BlockKey[],
  at: BlockAddress,
): number | null {
  const seen = [...at.above, at.block, ...at.below];
  const own = blocks.flatMap((block, index) => (block.raw === at.block.raw ? [index] : []));
  const onPage = seen.filter((block) => block.raw === at.block.raw).length;
  if (own.length === 1 && onPage === 1) {
    return own[0];
  }
  const page = readAsNfc(seen);
  const ordinal = at.above.length;
  const answers = new Set(
    oneOutsideOp(page, readAsNfc(blocks)).map((reading) => reading(ordinal)),
  );
  return answers.size === 1 ? [...answers][0] : null;
}

export function copiesOf(blocks: readonly BlockKey[], { raw }: BlockKey): number {
  return readAsNfc(blocks).filter((held) => held === raw.normalize("NFC")).length;
}

export function copiesLeftOf(
  line: string,
  at: BlockAddress,
  blocks: readonly BlockKey[],
  reads: (line: string) => string = (same) => same,
): number {
  const isLine = (bullet: string) => reads(bullet).normalize("NFC") === reads(line).normalize("NFC");
  return moreThanTheOthers(at, blocks, (held) => held.flatMap(({ raw }) => bulletsOfRaw(raw)).filter(isLine).length);
}

export function blocksInPlaceOf(at: BlockAddress, blocks: readonly BlockKey[]): number[] {
  const found = findBlock(blocks, at);
  if (found != null) {
    return [found];
  }
  const known = readAsNfc([...at.above, ...at.below]);
  return readAsNfc(blocks).flatMap((raw, ordinal) => {
    const twin = known.indexOf(raw);
    if (twin >= 0) {
      known.splice(twin, 1);
      return [];
    }
    return blocks[ordinal].time === at.block.time ? [ordinal] : [];
  });
}

export function linesBeside(at: BlockAddress): string[] {
  return [...at.above, ...at.below].flatMap(({ raw }) => bulletsOfRaw(raw));
}

function moreThanTheOthers(
  at: BlockAddress,
  blocks: readonly BlockKey[],
  count: (held: BlockKey[]) => number,
): number {
  const others = [...at.above, ...at.below];
  const times = [...new Set(blocks.map(({ time }) => time))];
  return times
    .map((time) => {
      const isThen = (block: BlockKey) => block.time === time;
      return Math.max(0, count(blocks.filter(isThen)) - count(others.filter(isThen)));
    })
    .reduce((total, more) => total + more, 0);
}

type Neighbours = { above?: string; below?: string };

function neighboursOf(raws: readonly string[], ordinal: number): Neighbours {
  return { above: raws[ordinal - 1], below: raws[ordinal + 1] };
}

function sharesALine(raw: string | undefined, other: string): boolean {
  const lines = other.split("\n");
  return raw != null && raw.split("\n").some((line) => line !== "" && lines.includes(line));
}

export function findUnchanged(
  blocks: readonly BlockKey[],
  at: BlockAddress,
): number | null {
  const page = readAsNfc([...at.above, at.block, ...at.below]);
  const note = readAsNfc(blocks);
  const ordinal = at.above.length;
  if (sameList(page, note)) {
    return ordinal;
  }
  const { above, below } = neighboursOf(page, ordinal);
  const own = note.flatMap((raw, index) => (raw === page[ordinal] ? [index] : []));
  const keepsAbove = (index: number) => neighboursOf(note, index).above === above;
  const keepsBelow = (index: number) => neighboursOf(note, index).below === below;
  const keepsBoth = own.filter((index) => keepsAbove(index) && keepsBelow(index));
  const hasTwin = own.length > 1 || page.filter((raw) => raw === page[ordinal]).length > 1;
  const mayBeItself = (raw: string | undefined) =>
    raw != null && !page.includes(raw) && sharesALine(raw, page[ordinal]);
  const keepsOne = hasTwin
    ? []
    : own.filter((index) => {
        const now = neighboursOf(note, index);
        return (
          (keepsAbove(index) && !mayBeItself(now.below)) ||
          (below != null && keepsBelow(index) && !mayBeItself(now.above))
        );
      });
  const found = keepsBoth.length > 0 ? keepsBoth : keepsOne;
  return found.length === 1 ? found[0] : null;
}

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
  const raws = before.map((block) => block.raw);
  const now = after.map((block) => block.raw);
  const moved = new Map<number, number>();
  let start: [number, number] = [0, 0];
  const bounds: [number, number][] = [
    ...commonRun(raws, now),
    [raws.length, now.length],
  ];
  for (const [oldAt, newAt] of bounds) {
    pairByTimeThenSharedLines(before, after, start, [oldAt, newAt], moved);
    if (oldAt < raws.length) {
      moved.set(oldAt, newAt);
    }
    start = [oldAt + 1, newAt + 1];
  }
  return moved;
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
  moved: Map<number, number>,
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
  for (const { old, now } of pairs) {
    if (!moved.has(old) && !taken.has(now)) {
      taken.add(now);
      moved.set(old, now);
    }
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
