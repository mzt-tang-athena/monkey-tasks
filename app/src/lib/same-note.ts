import type { TaskItem } from "@/types/task";

export type SeenNote = Pick<TaskItem, "uri" | "text" | "data">;

const IN_ANY_NAMESAKE = /^(---|(kind|created|title):.*|\s*)$/;

function linesOf({ text }: SeenNote): Set<string> {
  return new Set(text.split(/\r?\n/));
}

function linesKept(before: SeenNote, now: SeenNote): string[] {
  const lines = linesOf(now);
  return [...linesOf(before)].filter((line) => lines.has(line));
}

function isRewritten(before: SeenNote, now: SeenNote): boolean {
  const isOwn = (line: string) => !IN_ANY_NAMESAKE.test(line);
  const isProof = (line: string) =>
    isOwn(line) || (namesItsMinute(before) && line.startsWith("title:"));
  return [...linesOf(before)].filter(isOwn).length > 1 && !linesKept(before, now).some(isProof);
}

function namesItsMinute({ data }: SeenNote): boolean {
  return /T\d{2}:\d{2}/.test(data?.created ?? "");
}

export function namesItsSecond({ data }: SeenNote): boolean {
  return /T\d{2}:\d{2}:\d{2}/.test(data?.created ?? "");
}

export function isSameNote(
  before: SeenNote,
  now: SeenNote,
  newcomers: readonly SeenNote[],
): boolean {
  if (before.text === now.text) {
    return true;
  }
  const born = before.data?.created;
  if (born != null && born !== now.data?.created) {
    return false;
  }
  const kept = linesKept(before, now).length;
  const couldBeTheSame = (other: SeenNote) =>
    other.uri !== now.uri &&
    other.data?.created === born &&
    linesKept(before, other).length >= kept;
  return (
    !newcomers.some(couldBeTheSame) && (namesItsSecond(before) || !isRewritten(before, now))
  );
}
