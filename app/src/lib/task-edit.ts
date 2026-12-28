import { endOf, type TaskEnd } from "@/lib/work-rules";
import type { TaskEdit, TaskItem, WorkKindLink } from "@/types/task";

export type SeenTask = TaskEdit & { end: TaskEnd };

export function kindLinkOf(task: TaskItem): WorkKindLink | null {
  const kind: unknown = task.data?.kind;
  return kind === "[[tasks]]" ||
    kind === "[[deeds]]" ||
    kind === "[[quests]]" ||
    kind === "[[series]]"
    ? kind
    : null;
}

function listName(link: string): string {
  const trimmed = link.trim();
  return trimmed.startsWith("[[") && trimmed.endsWith("]]")
    ? trimmed.slice(2, -2)
    : trimmed;
}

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

export function seenIn(task: TaskItem): SeenTask {
  return { ...draftOf(task), end: endOf(task) };
}

export function pickFields(
  edit: Partial<SeenTask>,
  keep: (field: keyof SeenTask) => boolean,
): Partial<SeenTask> {
  return Object.fromEntries(
    Object.entries(edit).filter(
      ([field, value]) => value !== undefined && keep(field as keyof SeenTask),
    ),
  ) as Partial<SeenTask>;
}

function same(a: unknown, b: unknown): boolean {
  return Array.isArray(a) && Array.isArray(b)
    ? a.length === b.length && a.every((value, at) => value === b[at])
    : (a ?? null) === (b ?? null);
}

export function changedFields(
  edit: Partial<SeenTask>,
  from: Partial<SeenTask>,
): Partial<SeenTask> {
  return pickFields(edit, (field) => !same(edit[field], from[field]));
}

export function isEmptyEdit(edit: Partial<SeenTask>): boolean {
  return Object.keys(edit).length === 0;
}
