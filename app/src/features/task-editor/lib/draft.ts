import { parseFrontmatter } from "@monkey-tasks/schemas";
import type { TaskEdit, TaskItem, WorkKindLink } from "@/types/task";

/** The link form of a work note's kind, for the editor's draft. */
export function kindLinkOf(task: TaskItem): WorkKindLink | null {
  const kind: unknown = task.data?.kind;
  return kind === "[[tasks]]" || kind === "[[deeds]]" || kind === "[[quests]]"
    ? kind
    : null;
}

/** The draft the editor holds: the vault fields, plain. */
export function draftOf(task: TaskItem): TaskEdit {
  return {
    name: task.data?.title ?? task.name,
    kind: kindLinkOf(task),
    status: task.data?.status ?? null,
    due: task.data?.due ?? null,
    recurrence: task.data?.recurrence ?? null,
    list: task.data?.list == null ? null : listName(task.data.list),
    reminders: task.data?.reminders ?? [],
    alertWeight: task.data?.["alert weight"] ?? "quiet",
    body: task.body,
  };
}

/** "[[Focus]]" -> "Focus"; a bare value passes through. */
export function listName(link: string): string {
  const trimmed = link.trim();
  return trimmed.startsWith("[[") && trimmed.endsWith("]]")
    ? trimmed.slice(2, -2)
    : trimmed;
}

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

/**
 * The route decodes params, and a SAF uri already carries percent
 * escapes of its own, so the id can arrive once or twice decoded.
 * Compare every form the route may hand back.
 */
export function findTask(tasks: TaskItem[], id: string): TaskItem | undefined {
  return (
    tasks.find((task) => task.id === id) ??
    tasks.find((task) => decode(task.id) === id) ??
    tasks.find((task) => task.id === decode(id))
  );
}

/**
 * The editor writes work frontmatter, so a task, a deed or a quest may
 * open in it. A series keeps its read-only screen until the evergreen
 * ticket, because the editor has no fields for what makes it one.
 */
export function isWorkNote(task: TaskItem): boolean {
  const kind: unknown = task.data?.kind;
  return (
    kind === "[[tasks]]" || kind === "[[deeds]]" || kind === "[[quests]]"
  );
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
