import { parseFrontmatter } from "@mzt-tang-athena/schemas";
import type { TaskItem } from "@/types/task";

export type SeenNote = Pick<TaskItem, "uri" | "text">;

type Identity = { born: string | null; namesItsSecond: boolean; lines: ReadonlySet<string> };

const IN_ANY_NAMESAKE = /^(---|(kind|created|title):.*|\s*)$/;
const ZERO_SECONDS = /(T\d{2}:\d{2}):00$/;
const TO_THE_MINUTE = /T\d{2}:\d{2}/;
const TO_THE_SECOND = /T\d{2}:\d{2}:\d{2}/;

const identities = new WeakMap<SeenNote, Identity>();

function identityOf(note: SeenNote): Identity {
  const known = identities.get(note);
  if (known != null) {
    return known;
  }
  const text = note.text.replace(/^\uFEFF/, "");
  const { created } = parseFrontmatter("", text).values;
  const stamp = typeof created === "string" ? created : null;
  const identity = {
    born: stamp?.replace(ZERO_SECONDS, "$1") ?? null,
    namesItsSecond: TO_THE_SECOND.test(stamp ?? ""),
    lines: new Set(text.split(/\r?\n/)),
  };
  identities.set(note, identity);
  return identity;
}

function linesShared(one: SeenNote, other: SeenNote): string[] {
  const { lines } = identityOf(other);
  return [...identityOf(one).lines].filter((line) => lines.has(line));
}

function isRewritten(before: SeenNote, now: SeenNote): boolean {
  const { born, lines } = identityOf(before);
  const isOwn = (line: string) => !IN_ANY_NAMESAKE.test(line);
  const isProof = (line: string) =>
    isOwn(line) || (TO_THE_MINUTE.test(born ?? "") && line.startsWith("title:"));
  return [...lines].filter(isOwn).length > 1 && !linesShared(before, now).some(isProof);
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
    const { born, namesItsSecond } = identityOf(before);
    if (born != null && born !== identityOf(after).born) {
      return false;
    }
    const kept = linesShared(before, after).length;
    const isRival = (other: SeenNote) =>
      other.uri !== before.uri && other.uri !== after.uri && identityOf(other).born === born;
    const tookItsPlace = (other: SeenNote) => {
      const shared = linesShared(other, after).length;
      return textNow.has(other.uri) ? shared > kept : shared >= kept;
    };
    return (
      !came.some((other) => isRival(other) && linesShared(before, other).length >= kept) &&
      !moved.some((other) => isRival(other) && tookItsPlace(other)) &&
      (namesItsSecond || !isRewritten(before, after))
    );
  };
}
