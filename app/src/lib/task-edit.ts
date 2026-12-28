import { endOf, type TaskEnd } from "@/lib/work-rules";
import { keepReferenceText } from "@/lib/references/links";
import type { TaskEdit, TaskItem, WorkKindLink } from "@/types/task";

export type SeenTask = TaskEdit & { end: TaskEnd };
export type EditField = keyof TaskEdit;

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

export function fieldsOf(edit: Partial<SeenTask>): EditField[] {
  return (Object.keys(edit) as (keyof SeenTask)[]).filter((field) => field !== "end");
}

export const NOT_ON_AN_EVERGREEN = {
  status: null,
  due: null,
  recurrence: null,
  reminders: [],
  list: null,
  alertWeight: "quiet",
} satisfies Partial<TaskEdit>;

export function fitsKind(kind: TaskEdit["kind"], typed: Partial<TaskEdit>): boolean {
  if (kind === "[[series]]") {
    const kept = { ...NOT_ON_AN_EVERGREEN, ...typed };
    return isEmptyEdit(changedFields(NOT_ON_AN_EVERGREEN, kept));
  }
  if (kind === "[[quests]]" && typed.due === null) {
    return false;
  }
  return kind === "[[deeds]]" || typed.status == null;
}

export function overReferenceText(edit: TaskEdit, base: TaskItem, now: TaskEdit): TaskEdit {
  return same(edit.body, base.body)
    ? edit
    : { ...edit, body: keepReferenceText(edit.body, base.body, now.body) };
}

function wouldChangeTheEnd(edit: TaskEdit, base: TaskItem, end: TaskEnd): boolean {
  const { kind, status } = changedFields(edit, draftOf(base));
  if (endOf(base) !== "open" || end === "open" || (kind === undefined && status === undefined)) {
    return false;
  }
  return end === "done"
    ? edit.status != null && edit.status !== "[[done]]"
    : edit.status !== "[[dropped]]";
}

export function keptEdit(
  edit: TaskEdit,
  base: TaskItem,
  now: SeenTask,
  taken: readonly EditField[],
): TaskEdit {
  const given: readonly string[] = wouldChangeTheEnd(edit, base, now.end)
    ? [...taken, "kind", "status"]
    : taken;
  if (given.length === 0) {
    return edit;
  }
  const opened = draftOf(base);
  const typed = changedFields(edit, opened);
  const keepsKind =
    typed.kind != null &&
    !given.includes("kind") &&
    fitsKind(typed.kind, pickFields(now, (field) => given.includes(field)));
  const cameWithKind: Partial<TaskEdit> =
    typed.kind == null || keepsKind
      ? {}
      : typed.kind === "[[series]]"
        ? NOT_ON_AN_EVERGREEN
        : { status: edit.status };
  const pickedAlone = changedFields(typed, cameWithKind);
  const kept = pickFields(
    typed,
    (field) =>
      !given.includes(field) &&
      (field !== "kind" || keepsKind) &&
      (field in pickedAlone || !(field in cameWithKind)) &&
      fitsKind(keepsKind ? typed.kind : now.kind, { [field]: typed[field] }),
  );
  return { ...opened, ...kept };
}
