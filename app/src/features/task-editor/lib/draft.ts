import { liveRowId } from "@/stores/tasks/rows";
import type { TaskEdit, TaskItem, WorkKindLink } from "@/types/task";

/** The link form of a work note's kind, for the editor's draft. */
export function kindLinkOf(task: TaskItem): WorkKindLink | null {
  const kind: unknown = task.data?.kind;
  return kind === "[[tasks]]" ||
    kind === "[[deeds]]" ||
    kind === "[[quests]]" ||
    kind === "[[series]]"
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
    tasks.find((task) => task.id === decode(id)) ??
    tasks.find((task) => task.id === liveRowId(id))
  );
}

/** The editor writes work frontmatter, so any work note may open in it. */
export function isWorkNote(task: TaskItem): boolean {
  return kindLinkOf(task) != null;
}

/**
 * Frontmatter as the reader shows it: keys in order with their values,
 * lists joined on one line. A note keeps every property it carries.
 */
export function frontmatterEntries(
  data: TaskItem["data"] | TaskItem["frontmatter"] | null,
): [string, string][] {
  return Object.entries(data ?? {}).map(([key, value]): [string, string] => [
    key,
    Array.isArray(value)
      ? value.join(", ")
      : value == null
        ? ""
        : String(value),
  ]);
}
