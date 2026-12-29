import type { TaskItem } from "@/types/task";

function linesKept(before: TaskItem, now: TaskItem): number {
  const lines = new Set(now.text.split("\n"));
  return [...new Set(before.text.split("\n"))].filter((line) => lines.has(line)).length;
}

export function isSameNote(before: TaskItem, now: TaskItem, others: TaskItem[]): boolean {
  if (before.text === now.text) {
    return true;
  }
  const born = before.data?.created;
  const bornNow = now.data?.created;
  if (born != null && bornNow != null && born !== bornNow) {
    return false;
  }
  const kept = linesKept(before, now);
  return !others.some(
    (other) =>
      other.uri !== now.uri &&
      other.data?.created === born &&
      linesKept(before, other) >= kept,
  );
}
