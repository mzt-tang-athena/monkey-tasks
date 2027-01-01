export type Pair = { mine: string; theirs: string };

export type Differences = { brief: Pair[]; hidden: number; whole: Pair[]; isCut: boolean };

type Stretch = { mine: [number, number]; theirs: [number, number] };

const SHORT = 100;
const AROUND = 24;
const BRIEF = 2;
const COMPARISONS = 1_000_000;

export const NOT_THERE = "Not there";

function asRead(text: string): string {
  return text.normalize("NFC").replace(/\p{Cf}/gu, "").replace(/\s+/g, " ").trim();
}

function codePoint(char: string): string {
  return `[U+${char.codePointAt(0)!.toString(16).toUpperCase().padStart(4, "0")}]`;
}

function inCodePoints(text: string): string {
  return text.replace(/[^ -~]/gu, codePoint);
}

function withSpaces(text: string): string {
  return text
    .replace(/[·→¶␍]|[^\S \t\r\n]/g, codePoint)
    .replace(/\t/g, "→")
    .replace(/\r/g, "␍")
    .replace(/^ +| +$| {2,}/gm, (spaces) => "·".repeat(spaces.length))
    .replace(/\n/g, "¶\n");
}

function withHidden(text: string): string {
  return text.replace(/\p{M}|\p{Cf}/gu, codePoint);
}

function withMarks(text: string): string {
  return withSpaces(withHidden(text));
}

function quoted(text: string): string {
  return `“${text}”`;
}

export function readsTheSame(a: string, b: string): boolean {
  return asRead(a) === asRead(b);
}

export function apart(mine: string, theirs: string, none = NOT_THERE): Pair {
  const drawn = [(text: string) => text, withSpaces, withMarks, inCodePoints, quoted]
    .slice(hidesASpace(mine, theirs) ? 1 : 0)
    .map((draw) => ({ mine: mine && draw(mine), theirs: theirs && draw(theirs) }))
    .map((pair) => ({ mine: pair.mine || none, theirs: pair.theirs || none }));
  return drawn.find((pair) => !readsTheSame(pair.mine, pair.theirs)) ?? drawn[0];
}

function sameFromStart(a: readonly string[], b: readonly string[]): number {
  const end = Math.min(a.length, b.length);
  let at = 0;
  while (at < end && a[at] === b[at]) {
    at += 1;
  }
  return at;
}

function stretchesOf(mine: readonly string[], theirs: readonly string[]): Stretch[] {
  const head = sameFromStart(mine, theirs);
  const tail = sameFromStart(mine.slice(head).reverse(), theirs.slice(head).reverse());
  const a = mine.slice(head, mine.length - tail);
  const b = theirs.slice(head, theirs.length - tail);
  if (a.length === 0 && b.length === 0) {
    return [];
  }
  if (a.length === 0 || b.length === 0 || a.length * b.length > COMPARISONS) {
    return [{ mine: [head, head + a.length], theirs: [head, head + b.length] }];
  }
  const width = b.length + 1;
  const common = new Uint32Array((a.length + 1) * width);
  for (let i = a.length - 1; i >= 0; i -= 1) {
    for (let j = b.length - 1; j >= 0; j -= 1) {
      common[i * width + j] =
        a[i] === b[j]
          ? common[(i + 1) * width + j + 1] + 1
          : Math.max(common[(i + 1) * width + j], common[i * width + j + 1]);
    }
  }
  const found: Stretch[] = [];
  let [i, j] = [0, 0];
  while (i < a.length || j < b.length) {
    const [fromA, fromB] = [i, j];
    while ((i < a.length || j < b.length) && !(i < a.length && j < b.length && a[i] === b[j])) {
      if (j === b.length || (i < a.length && common[(i + 1) * width + j] >= common[i * width + j + 1])) {
        i += 1;
      } else {
        j += 1;
      }
    }
    if (i > fromA || j > fromB) {
      found.push({ mine: [head + fromA, head + i], theirs: [head + fromB, head + j] });
    }
    while (i < a.length && j < b.length && a[i] === b[j]) {
      i += 1;
      j += 1;
    }
  }
  return found;
}

const isBlank = (texts: readonly string[]) => texts.every((text) => text.trim() === "");

function wordsOf(text: string): string[] {
  return text.match(/\s|\S+/g) ?? [];
}

function oddSpaces(text: string): string {
  const kept = text.trimEnd();
  return [text.slice(kept.length), ...(kept.match(/^ +| *\n +| +\n|\t|[^\S \n]/g) ?? [])].join("|");
}

function hidesASpace(mine: string, theirs: string): boolean {
  const [a, b] = [wordsOf(mine), wordsOf(theirs)];
  return (
    oddSpaces(mine) !== oddSpaces(theirs) ||
    stretchesOf(a, b).some((stretch) => isBlank(a.slice(...stretch.mine)) && isBlank(b.slice(...stretch.theirs)))
  );
}

function joined(stretches: Stretch[], isNear: (last: Stretch, next: Stretch) => boolean): Stretch[] {
  const all: Stretch[] = [];
  for (const next of stretches) {
    const last = all.at(-1);
    if (last != null && isNear(last, next)) {
      last.mine[1] = next.mine[1];
      last.theirs[1] = next.theirs[1];
    } else {
      all.push(next);
    }
  }
  return all.length === stretches.length ? all : joined(all, isNear);
}

function inCharacters(mine: string, theirs: string): Stretch[] {
  const [a, b] = [wordsOf(mine), wordsOf(theirs)];
  const at = (words: string[], [from, to]: [number, number]): [number, number] => {
    const start = Array.from(words.slice(0, from).join("")).length;
    return [start, start + Array.from(words.slice(from, to).join("")).length];
  };
  return joined(
    stretchesOf(a, b).map((stretch) => ({ mine: at(a, stretch.mine), theirs: at(b, stretch.theirs) })),
    (last, next) => next.mine[0] - last.mine[1] <= AROUND,
  );
}

function cut(text: string[], from: number, to: number): string {
  const wordAfter = text.indexOf(" ", from) + 1;
  const start = from === 0 || wordAfter === 0 || wordAfter > from + AROUND ? from : wordAfter;
  const wordBefore = text.lastIndexOf(" ", to - 1);
  const end = to === text.length || wordBefore <= to - AROUND ? to : wordBefore;
  const words = text.slice(start, end).join("").trim();
  return `${start > 0 ? "…" : ""}${words}${end < text.length ? "…" : ""}`;
}

function excerpt(mine: string, theirs: string, stretch: Stretch): Pair {
  const [a, b] = [Array.from(mine), Array.from(theirs)];
  const shared = sameFromStart(a.slice(...stretch.mine), b.slice(...stretch.theirs));
  const show = (text: string[], [start, end]: [number, number]) => {
    const from = Math.max(0, start + shared - AROUND);
    return cut(text, from, Math.min(text.length, from + SHORT, end + AROUND));
  };
  return { mine: show(a, stretch.mine), theirs: show(b, stretch.theirs) };
}

function withALineAround({ mine, theirs }: Stretch, lines: readonly string[]): Stretch {
  const above = lines.slice(0, mine[0]).findLastIndex((line) => line.trim() !== "");
  const below = lines.slice(mine[1]).findIndex((line) => line.trim() !== "");
  const [before, after] = above >= 0 ? [mine[0] - above, 0] : [0, below + 1];
  return {
    mine: [mine[0] - before, mine[1] + after],
    theirs: [theirs[0] - before, theirs[1] + after],
  };
}

function opening(text: string): string {
  const all = Array.from(text);
  return cut(all, 0, Math.min(all.length, SHORT));
}

function briefly({ mine, theirs }: Pair, isOneSided: boolean): Pair[] {
  if (isOneSided) {
    return [{ mine: opening(mine), theirs: opening(theirs) }];
  }
  if (Math.max(mine.length, theirs.length) <= SHORT) {
    return [{ mine, theirs }];
  }
  return inCharacters(mine, theirs)
    .map((stretch) => excerpt(mine, theirs, stretch))
    .map((pair) =>
      readsTheSame(pair.mine, pair.theirs)
        ? { mine: withHidden(pair.mine), theirs: withHidden(pair.theirs) }
        : pair,
    );
}

export function differencesOf(mine: string[], theirs: string[], none: string): Differences {
  const [allMine, allTheirs] = [mine.join("\n"), theirs.join("\n")];
  if (allMine === allTheirs) {
    return { brief: [], hidden: 0, whole: [], isCut: false };
  }
  if (Math.max(allMine.length, allTheirs.length) <= SHORT) {
    const pair = apart(allMine, allTheirs, none);
    return { brief: [pair], hidden: 0, whole: [pair], isCut: false };
  }
  const isBlankIn = (stretch: Stretch) =>
    [mine.slice(...stretch.mine), theirs.slice(...stretch.theirs)].some(
      (lines) => lines.length > 0 && isBlank(lines),
    );
  const isGap = (last: Stretch, next: Stretch) =>
    isBlank(mine.slice(last.mine[1], next.mine[0])) && (isBlankIn(last) || isBlankIn(next));
  const texts = joined(stretchesOf(mine, theirs), isGap)
    .map((stretch) => (isBlankIn(stretch) ? withALineAround(stretch, mine) : stretch))
    .map((stretch): [string, string] => [
      mine.slice(...stretch.mine).join("\n"),
      theirs.slice(...stretch.theirs).join("\n"),
    ]);
  const whole = texts.map(([a, b]) => apart(a, b));
  const stretches = texts.flatMap(([a, b], at) => briefly(whole[at], a === "" || b === ""));
  const brief = stretches.slice(0, BRIEF);
  const isCut =
    brief.length !== whole.length ||
    brief.some((pair, at) => pair.mine !== whole[at].mine || pair.theirs !== whole[at].theirs);
  return { brief, hidden: stretches.length - brief.length, whole, isCut };
}
