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

function withMarks(text: string): string {
  return text
    .replace(/[·→¶␍]|\p{M}|\p{Cf}/gu, codePoint)
    .replace(/[^\S \t\r\n]/gu, codePoint)
    .replace(/\t/g, "→")
    .replace(/\r/g, "␍")
    .replace(/^ +| +$| {2,}/gm, (spaces) => "·".repeat(spaces.length))
    .replace(/\n/g, "¶\n");
}

export function readsTheSame(a: string, b: string): boolean {
  return asRead(a) === asRead(b);
}

export function apart(mine: string, theirs: string, none = NOT_THERE): Pair {
  const words = { mine: mine === "" ? none : mine, theirs: theirs === "" ? none : theirs };
  if (mine === theirs || !readsTheSame(words.mine, words.theirs)) {
    return words;
  }
  if (mine === "" || theirs === "") {
    return {
      mine: mine === "" ? none : `“${withMarks(mine)}”`,
      theirs: theirs === "" ? none : `“${withMarks(theirs)}”`,
    };
  }
  const marked = { mine: withMarks(mine), theirs: withMarks(theirs) };
  return marked.mine.normalize("NFC") === marked.theirs.normalize("NFC")
    ? { mine: inCodePoints(mine), theirs: inCodePoints(theirs) }
    : marked;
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

function wordsOf(text: string): string[] {
  return text.match(/\s|\S+/g) ?? [];
}

function lengthOf(words: readonly string[]): number {
  return words.reduce((total, word) => total + Array.from(word).length, 0);
}

function inCharacters(mine: string, theirs: string): Stretch[] {
  const [a, b] = [wordsOf(mine), wordsOf(theirs)];
  const at = (words: string[], [from, to]: [number, number]): [number, number] => {
    const start = lengthOf(words.slice(0, from));
    return [start, start + lengthOf(words.slice(from, to))];
  };
  const joined: Stretch[] = [];
  for (const stretch of stretchesOf(a, b)) {
    const next = { mine: at(a, stretch.mine), theirs: at(b, stretch.theirs) };
    const last = joined.at(-1);
    if (last != null && next.mine[0] - last.mine[1] <= AROUND) {
      last.mine[1] = next.mine[1];
      last.theirs[1] = next.theirs[1];
    } else {
      joined.push(next);
    }
  }
  return joined;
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

const isBlank = (lines: readonly string[]) => lines.every((line) => line.trim() === "");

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

function briefly(mine: string, theirs: string, whole: Pair): Pair[] {
  if (mine === "" || theirs === "") {
    return [{ mine: opening(whole.mine), theirs: opening(whole.theirs) }];
  }
  if (Math.max(mine.length, theirs.length) <= SHORT) {
    return [whole];
  }
  return inCharacters(mine, theirs).map((stretch) => {
    const { mine: a, theirs: b } = excerpt(mine, theirs, stretch);
    return apart(a, b);
  });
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
    isBlank(mine.slice(...stretch.mine)) && isBlank(theirs.slice(...stretch.theirs));
  const all = stretchesOf(mine, theirs);
  const worded = all.filter((stretch) => !isBlankIn(stretch));
  const shown =
    worded.length > 0 ? worded : all.map((stretch) => withALineAround(stretch, mine));
  const texts = shown.map((stretch): [string, string] => [
    mine.slice(...stretch.mine).join("\n"),
    theirs.slice(...stretch.theirs).join("\n"),
  ]);
  const whole = texts.map(([a, b]) => apart(a, b));
  const stretches = texts.flatMap(([a, b], at) => briefly(a, b, whole[at]));
  const brief = stretches.slice(0, BRIEF);
  const isCut =
    brief.length !== whole.length ||
    brief.some((pair, at) => pair.mine !== whole[at].mine || pair.theirs !== whole[at].theirs);
  return { brief, hidden: stretches.length - brief.length, whole, isCut };
}
