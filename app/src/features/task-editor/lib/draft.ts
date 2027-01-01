import { parseFrontmatter } from "@mzt-tang-athena/schemas";
import { kindLinkOf } from "@/lib/task-edit";
import type { TaskItem } from "@/types/task";

/** Reminder datetimes, one per line. */
export function parseReminders(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== "");
}

/** `decodeURIComponent`, or the value itself when it is not valid. */
export function decode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function findBy(
  tasks: TaskItem[],
  key: "id" | "uri",
  value: string,
): TaskItem | undefined {
  return (
    tasks.find((task) => task[key] === value) ??
    tasks.find((task) => decode(task[key]) === value) ??
    tasks.find((task) => task[key] === decode(value))
  );
}

export function findTask(tasks: TaskItem[], id: string): TaskItem | undefined {
  return findBy(tasks, "id", id);
}

export function taskAt(tasks: TaskItem[], uri: string): TaskItem | undefined {
  return findBy(tasks, "uri", uri) ?? findTask(tasks, uri);
}

/** The editor writes work frontmatter, so any work note may open in it. */
export function isWorkNote(task: TaskItem): boolean {
  return kindLinkOf(task) != null;
}

/**
 * Frontmatter as the reader shows it: keys in file order with their
 * values, lists joined on one line. The vault parser already reads
 * the block between the --- fences, so a non-task note keeps every
 * property it carries.
 */
export function frontmatterEntries(text: string): [string, string][] {
  const { values } = parseFrontmatter("", text);
  return Object.entries(values).map(([key, value]): [string, string] => [
    key,
    Array.isArray(value) ? value.join(", ") : value ?? "",
  ]);
}
