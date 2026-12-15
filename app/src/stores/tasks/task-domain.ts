import type { AlertWeight, TaskStatus } from "@monkey-tasks/schemas";
import { monthEndRule, nextAfter } from "@/lib/recurrence";
import { isOptional, kindOf, rulesOf } from "@/lib/work-rules";
import type {
  TaskFields,
  TaskItem,
  WorkData,
  WorkKindLink,
  WorkPatch,
} from "@/types/task";
import { optimisticRevision } from "./revision";
import {
  formatLocal,
  nowStamp,
  parseStoredDate,
  startOfDay,
} from "@/utils/dates";

/** The fields every next occurrence keeps, shared by vault and row stores. */
export type SpawnFields = {
  title: string;
  kind: WorkKindLink;
  series: string | null;
  due: string;
  recurrence: string;
  list: string | null;
  reminders: string[];
  alertWeight: AlertWeight;
  body: string;
};

export type SpawnInput = SpawnFields & {
  /** The completed note's file name without ".md". */
  previous: string;
};

export function taskIsDropped(data: WorkData): boolean {
  return data.status === "[[dropped]]";
}

/**
 * The day a quest tick records: today, keeping the quest's time of day.
 * A tick means "I went", so the completed note moves onto the day it
 * was ticked (ADR `20261124-optional-quests-and-evergreens`).
 */
export function tickedDue(task: TaskFields, now: Date = new Date()): string {
  const stored = task.data?.due ? parseStoredDate(task.data.due) : null;
  const day = startOfDay(now);
  if (stored?.hasTime) {
    return formatLocal(
      new Date(
        day.getFullYear(),
        day.getMonth(),
        day.getDate(),
        stored.date.getHours(),
        stored.date.getMinutes(),
      ),
      true,
    );
  }
  return formatLocal(day, false);
}

function shiftedReminders(
  reminders: readonly string[] | null | undefined,
  from: string | null,
  to: string,
): string[] {
  const before = from ? parseStoredDate(from) : null;
  const after = parseStoredDate(to);
  if (before == null || after == null || !reminders?.length) {
    return [];
  }
  const days = Math.round(
    (startOfDay(after.date).getTime() - startOfDay(before.date).getTime()) /
      86400000,
  );
  const shifted: string[] = [];
  for (const value of reminders) {
    const parsed = parseStoredDate(value);
    if (parsed == null) {
      continue;
    }
    const moved = new Date(parsed.date);
    moved.setDate(moved.getDate() + days);
    shifted.push(formatLocal(moved, parsed.hasTime));
  }
  return shifted;
}

/** The next date of a recurring task, or null for a plain one. */
export function nextDue(
  task: TaskFields,
  now: Date = new Date(),
): string | null {
  const rule = task.data?.recurrence;
  if (!rule) {
    return null;
  }
  const due = isOptional(task) ? tickedDue(task, now) : task.data?.due;
  return nextAfter(rule, due);
}

/** The status a toggle writes beside `completed`. */
export function statusFor(
  task: TaskFields,
  to: "done" | "open",
): TaskStatus | undefined {
  if (rulesOf(task)?.ends !== "status") {
    return undefined;
  }
  return to === "done" ? "[[done]]" : "[[active]]";
}

export function donePatch(task: TaskFields, at: Date): WorkPatch {
  const moved =
    kindOf(task) === "quests" ? { due: tickedDue(task, at) } : {};
  return {
    completed: nowStamp(),
    status: statusFor(task, "done"),
    ...moved,
  };
}

export function dropPatch(task: TaskFields): WorkPatch {
  return rulesOf(task)?.ends === "status"
    ? { status: "[[dropped]]" }
    : { kind: "[[deeds]]", status: "[[dropped]]" };
}

/** Everything the next occurrence of `task` keeps, due on `due`. */
export function spawnFields(
  task: TaskFields,
  due: string,
  now: Date = new Date(),
): SpawnFields {
  const data = task.data;
  const series =
    data != null && "series" in data
      ? ((data as { series?: string | null }).series ?? null)
      : null;
  const anchor = isOptional(task) ? tickedDue(task, now) : (data?.due ?? null);
  return {
    title: data?.title ?? task.name,
    kind: data?.kind === "[[quests]]" ? "[[quests]]" : "[[tasks]]",
    series,
    due,
    recurrence:
      data?.recurrence == null || anchor == null
        ? (data?.recurrence ?? "")
        : monthEndRule(data.recurrence, anchor),
    list: data?.list ?? null,
    reminders: isOptional(task)
      ? shiftedReminders(data?.reminders, data?.due ?? null, due)
      : due.includes("T")
        ? [due]
        : [],
    alertWeight: data?.["alert weight"] ?? "quiet",
    body: task.body,
  };
}

/** A next occurrence's public row, for the frame before its write lands. */
export function spawnPreview(
  task: TaskItem,
  due: string,
  now: Date,
  successorId: string,
  created: string,
): TaskItem | null {
  const data = task.data;
  if (data == null) {
    return null;
  }
  const fields = spawnFields(task, due, now);
  return {
    id: successorId,
    rev: optimisticRevision(),
    name: fields.title,
    body: fields.body,
    data: {
      kind: fields.kind,
      created,
      title: fields.title,
      due: fields.due,
      ...(fields.recurrence ? { recurrence: fields.recurrence } : {}),
      ...(fields.list == null ? {} : { list: fields.list }),
      ...(fields.reminders.length > 0 ? { reminders: fields.reminders } : {}),
      "alert weight": fields.alertWeight,
      ...(fields.series == null ? {} : { series: fields.series }),
      "recurrence previous": `[[${task.name}]]`,
    } as WorkData,
  };
}
