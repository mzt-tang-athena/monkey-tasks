const WHOLE = 100;
const AROUND = 24;

function sameFromStart(a: string[], b: string[]): number {
  const end = Math.min(a.length, b.length);
  let at = 0;
  while (at < end && a[at] === b[at]) {
    at += 1;
  }
  return at;
}

function cut(text: string[], from: number, to: number): string {
  const wordAfter = text.indexOf(" ", from) + 1;
  const start = from === 0 || wordAfter === 0 || wordAfter > from + AROUND ? from : wordAfter;
  const wordBefore = text.lastIndexOf(" ", to - 1);
  const end = to === text.length || wordBefore <= to - AROUND ? to : wordBefore;
  const words = text.slice(start, end).join("").trim();
  return `${start > 0 ? "…" : ""}${words}${end < text.length ? "…" : ""}`;
}

export function excerpts(mine: string, theirs: string): [string, string] {
  const [a, b] = [Array.from(mine), Array.from(theirs)];
  if (a.length <= WHOLE && b.length <= WHOLE) {
    return [mine, theirs];
  }
  const start = sameFromStart(a, b);
  const tail = sameFromStart(a.slice(start).reverse(), b.slice(start).reverse());
  const from = Math.max(0, start - AROUND);
  const show = (text: string[]) =>
    cut(text, from, Math.min(text.length, from + WHOLE, text.length - tail + AROUND));
  return [show(a), show(b)];
}
