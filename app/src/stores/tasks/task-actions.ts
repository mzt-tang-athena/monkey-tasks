import type { TaskStatus } from "@monkey-tasks/schemas";
import { monthEndRule, nextAfter } from "@/lib/recurrence";
import type { VaultAdapter } from "@/lib/vault/adapter";
import { setBlockList, updateProperty } from "@/lib/vault/frontmatter";
import { createNote, writeNoteIfUnchanged } from "@/lib/vault/notes";
import { formatLocal, nowStamp, parseStoredDate, startOfDay } from "@/utils/dates";
import { isOptional, rulesOf } from "@/lib/work-rules";
import { healDeedKind } from "@/lib/work-note";
import type { TaskItem, WorkData, WorkPatch } from "@/types/task";
import { applyPatch } from "./patch";
import { spawnContent, spawnFileName, type SpawnInput } from "./spawn";
import { taskFromText } from "./task-notes";

/**
 * The writes behind a tick and a reschedule, with no React and no
 * query cache in reach. The in-app tick and the notification buttons
 * both call them, so a button on a killed app writes the same note a
 * tap in the list does.
 */

/** A task whose frontmatter read. */
export type ReadTask = TaskItem & { data: WorkData };

export function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * A completion that failed after its next occurrence was made, and the
 * delete of that occurrence failed too. The new note stays, so its row
 * stays.
 */
export class SuccessorKeptError extends Error {
  readonly successor: TaskItem;

  constructor(cause: unknown, removal: unknown, successor: TaskItem) {
    super(
      `${messageOf(cause)}. The next occurrence could not be taken back: ${messageOf(removal)}`,
    );
    this.name = "SuccessorKeptError";
    this.successor = successor;
  }
}

/**
 * The day a quest tick records: today, keeping the quest's time of day.
 * A tick means "I went", so the completed note moves onto the day it
 * was ticked (ADR `20261124-optional-quests-and-evergreens`).
 */
export function tickedDue(task: TaskItem, now: Date = new Date()): string {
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

/**
 * A quest's due never rings, so its next note carries only the
 * reminders the operator set, moved by the same whole days the due
 * moved. A quest with none gets none.
 */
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

/** Everything the next occurrence of `task` keeps, due on `due`. */
export function spawnInput(task: TaskItem, due: string): SpawnInput {
  const data = task.data;
  const series =
    data != null && "series" in data
      ? ((data as { series?: string | null }).series ?? null)
      : null;
  // A quest's rule follows the day it was ticked, because the tick
  // moved its due there. A task's follows its stored due.
  const anchor = isOptional(task) ? tickedDue(task) : (data?.due ?? null);
  return {
    title: data?.title ?? task.name,
    previous: task.fileName.replace(/\.md$/, ""),
    // Only a quest keeps its kind; a deed's next note is a plain task.
    kind: data?.kind === "[[quests]]" ? "[[quests]]" : "[[tasks]]",
    series,
    due,
    // A bare rule on a late due day becomes the month-end rule, so the
    // next note keeps the day (ADR 0042).
    recurrence:
      data?.recurrence == null || anchor == null
        ? (data?.recurrence ?? "")
        : monthEndRule(data.recurrence, anchor),
    list: data?.list ?? null,
    reminders: isOptional(task)
      ? shiftedReminders(data?.reminders, data?.due ?? null, due)
      : // A date-only due carries no time of day, so no alarm.
        due.includes("T")
        ? [due]
        : [],
    alertWeight: data?.["alert weight"] ?? "quiet",
    body: task.body,
  };
}

/**
 * The status a toggle writes beside `completed`. A deed ends with a
 * status, and the contract keeps the two in step: a tick makes the deed
 * done, and a reopen returns it to Active, because the note does not
 * record which status it held before. A task ends with its tick alone,
 * so it writes none.
 */
export function statusFor(
  task: TaskItem,
  to: "done" | "open",
): TaskStatus | undefined {
  if (rulesOf(task)?.ends !== "status") {
    return undefined;
  }
  return to === "done" ? "[[done]]" : "[[active]]";
}

/**
 * The next date of a recurring task, or null for a plain one. A quest
 * counts from the day it is ticked, because its tick writes `due: D`
 * first (ADR `20261124-optional-quests-and-evergreens`).
 */
export function nextDue(task: TaskItem, now: Date = new Date()): string | null {
  const rule = task.data?.recurrence;
  if (!rule) {
    return null;
  }
  const due = isOptional(task) ? tickedDue(task, now) : task.data?.due;
  return nextAfter(rule, due);
}

export type Completion = {
  before: ReadTask;
  after: TaskItem;
  /** The next occurrence this tick made. */
  successor?: TaskItem;
};

export type CompleteOptions = {
  /** Make the next occurrence of a recurring task. */
  spawn: boolean;
  /** The next note's row id; its uri when absent. */
  successorId?: string;
  /** File names already in the task's folder. */
  taken: ReadonlySet<string>;
  /**
   * The next note a failed first try made and could not take back. This
   * try keeps it and only completes the task.
   */
  kept?: TaskItem;
};

/** A task the operator gave up on: its status is dropped. */
export function taskIsDropped(data: WorkData): boolean {
  return data.status === "[[dropped]]";
}

/**
 * Complete a task as the list's tick does. The write checks the file
 * still holds the text it was read from, because a button and a tick
 * can reach the same note from two queues. The next occurrence comes
 * first: a failed create leaves the series as it was. A failed
 * completion takes the new note back, so the worst case is two open
 * occurrences, never a lost series (ADR 0027).
 */
export function completeTask(
  adapter: VaultAdapter,
  before: ReadTask,
  options: CompleteOptions,
): Promise<Completion> {
  // A quest tick writes the day it was ticked before the next note is
  // made, so a skipped weekly quest lands on today and spawns next
  // week's.
  const moved = isOptional(before) ? { due: tickedDue(before) } : {};
  return settleTask(
    adapter,
    before,
    { completed: nowStamp(), status: statusFor(before, "done"), ...moved },
    options,
  );
}

/**
 * Drop a task: it takes the dropped status and no `completed`, because
 * the contract keeps a completed date for done alone. Only a deed ends
 * with a status, so a plain task becomes a dropped deed on this press:
 * that is the shape the old status write left, and it keeps the task
 * off the lists and on the board's Dropped group. A repeating task
 * makes its next occurrence first, as a tick does, so skipping one
 * occurrence never ends the series (ADR 20261125-reminder-actions).
 */
export function dropTask(
  adapter: VaultAdapter,
  before: ReadTask,
  options: CompleteOptions,
): Promise<Completion> {
  const patch: WorkPatch =
    rulesOf(before)?.ends === "status"
      ? { status: "[[dropped]]" }
      : { kind: "[[deeds]]", status: "[[dropped]]" };
  return settleTask(adapter, before, patch, options);
}

async function settleTask(
  adapter: VaultAdapter,
  before: ReadTask,
  patch: WorkPatch,
  options: CompleteOptions,
): Promise<Completion> {
  const after = applyPatch(before, patch);
  const due = options.spawn ? nextDue(before) : null;
  const writeCompletion = () =>
    writeNoteIfUnchanged(adapter, before.uri, before.text, after.text);
  if (due == null) {
    await writeCompletion();
    return { before, after };
  }
  if (options.kept != null) {
    await writeCompletion();
    return { before, after, successor: options.kept };
  }
  const input = spawnInput(before, due);
  const created = await createNote(
    adapter,
    adapter.parentOf(before.uri),
    spawnFileName(input.title, due, options.taken),
    spawnContent(input, nowStamp()),
    input.title,
  );
  const successor = taskFromText(
    {
      id: options.successorId ?? created.uri,
      uri: created.uri,
      fileName: created.fileName,
      name: input.title,
    },
    created.text,
  );
  if (successor == null) {
    throw new Error("the next occurrence did not read as a task");
  }
  try {
    await writeCompletion();
  } catch (error) {
    try {
      await adapter.remove(created.uri);
    } catch (removal) {
      throw new SuccessorKeptError(error, removal, successor);
    }
    throw error;
  }
  return { before, after, successor };
}

export type Rescheduled = { before: ReadTask; after: TaskItem };

/**
 * Move a task to a target moment: `due` and its one reminder both go to
 * `target`, a stored datetime, so the alarm rings then. The write checks
 * the file still holds the text it was read from. A month-end rule keeps
 * its day with the new due (ADR 0042).
 */
export async function rescheduleTask(
  adapter: VaultAdapter,
  before: ReadTask,
  target: string,
): Promise<Rescheduled> {
  let text = updateProperty(before.text, "due", target);
  const { recurrence, due } = before.data;
  if (recurrence != null) {
    const moved = due?.slice(0, 10) !== target.slice(0, 10);
    text = updateProperty(
      text,
      "recurrence",
      monthEndRule(recurrence, target, moved),
    );
  }
  text = setBlockList(text, "reminders", [target]);
  text = healDeedKind(text);
  await writeNoteIfUnchanged(adapter, before.uri, before.text, text);
  const after = taskFromText(before, text) ?? { ...before, text };
  return { before, after };
}
