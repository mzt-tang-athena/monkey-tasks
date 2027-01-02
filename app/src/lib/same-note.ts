import { parseFrontmatter } from "@mzt-tang-athena/schemas";
import type { TaskItem } from "@/types/task";

export type SeenNote = Pick<TaskItem, "uri" | "text">;

type Identity = {
  born: string | null;
  lines: ReadonlySet<string>;
  linesBeforeTicks: ReadonlySet<string>;
  bodyLines: readonly string[];
};

const IN_ANY_NAMESAKE = /^(---|(kind|created|title):.*|\s*)$/;
const TICKED = /^(\s*(?:[-*+]|\d+[.)])\s+\[)[xX]\]/;
const ZERO_SECONDS = /(T\d{2}:\d{2}):00$/;
const TO_THE_MINUTE = /T\d{2}:\d{2}/;
const TO_THE_SECOND = /T\d{2}:\d{2}:\d{2}/;

const linesOf = (text: string) => text.split(/\r?\n/);
const isOwn = (line: string) => !IN_ANY_NAMESAKE.test(line);

const identities = new WeakMap<SeenNote, Identity>();

function identityOf(note: SeenNote): Identity {
  const known = identities.get(note);
  if (known != null) {
    return known;
  }
  const text = note.text.replace(/^\uFEFF/, "");
  const { values, body } = parseFrontmatter("", text);
  const { created } = values;
  const lines = linesOf(text);
  const identity = {
    born: typeof created === "string" ? created.replace(ZERO_SECONDS, "$1") : null,
    lines: new Set(lines),
    linesBeforeTicks: new Set([...lines, ...lines.map((line) => line.replace(TICKED, "$1 ]"))]),
    bodyLines: linesOf(body).filter(isOwn),
  };
  identities.set(note, identity);
  return identity;
}

const keeps = (now: SeenNote, line: string) => identityOf(now).linesBeforeTicks.has(line);

function linesKept(before: SeenNote, now: SeenNote): string[] {
  return [...identityOf(before).lines].filter((line) => keeps(now, line));
}

function isRewritten(before: SeenNote, now: SeenNote): boolean {
  const { born, lines } = identityOf(before);
  const isProof = (line: string) =>
    isOwn(line) || (TO_THE_MINUTE.test(born ?? "") && line.startsWith("title:"));
  return [...lines].filter(isOwn).length > 1 && !linesKept(before, now).some(isProof);
}

export function bornWith(note: SeenNote, others: readonly SeenNote[]): SeenNote[] {
  const { born } = identityOf(note);
  return others
    .filter((other) => other.uri !== note.uri && identityOf(other).born === born)
    .map(({ uri, text }) => ({ uri, text }));
}

export function sameNoteBetween(
  then: readonly SeenNote[],
  now: readonly SeenNote[],
): (before: SeenNote, after: SeenNote) => boolean {
  const textThen = new Map(then.map(({ uri, text }) => [uri, text]));
  const textNow = new Map(now.map(({ uri, text }) => [uri, text]));
  const came = now.filter(({ uri }) => !textThen.has(uri));
  const moved = then.filter(({ uri, text }) => textNow.get(uri) !== text);

  return (before, after) => {
    if (before.text === after.text) {
      return true;
    }
    const { born, bodyLines } = identityOf(before);
    if (born != null && born !== identityOf(after).born) {
      return false;
    }
    const kept = linesKept(before, after).length;
    const lost = bodyLines.filter((line) => !keeps(after, line));
    const isRival = (other: SeenNote) =>
      other.uri !== before.uri && other.uri !== after.uri && identityOf(other).born === born;
    const couldBeBefore = (other: SeenNote) =>
      linesKept(before, other).length >= kept || lost.some((line) => keeps(other, line));
    const tookItsPlace = (other: SeenNote) => {
      const shared = linesKept(other, after).length;
      return textNow.has(other.uri) ? shared > kept : shared >= kept;
    };
    return (
      !came.some((other) => isRival(other) && couldBeBefore(other)) &&
      !moved.some((other) => isRival(other) && tookItsPlace(other)) &&
      (TO_THE_SECOND.test(born ?? "") || !isRewritten(before, after))
    );
  };
}
