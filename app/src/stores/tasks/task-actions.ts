import type { TaskStatus } from "@mzt-tang-athena/schemas";
import { monthEndRule, nextAfter } from "@/lib/recurrence";
import type { VaultReader, VaultWriter } from "@/lib/vault/adapter";
import { setBlockList, updateProperty } from "@/lib/vault/frontmatter";
import { NoteChangedError, createNote, writeNoteIfUnchanged } from "@/lib/vault/notes";
import { tickPauseMs } from "@/lib/vault/test-hooks";
import { formatLocal, nowStamp, parseStoredDate, startOfDay } from "@/utils/dates";
import { endOf, isOptional, kindOf, rulesOf } from "@/lib/work-rules";
import { healDeedKind } from "@/lib/work-note";
import type { TaskItem, WorkData, WorkPatch } from "@/types/task";
import { followMadeNote, forgetNote, keepMadeNote } from "./made-notes";
import { isNamedAs, nextNotesOf, type Expected, type NextNotes } from "./next-notes";
import { applyPatchText } from "./patch";
import { contentHash, spawnContent, spawnFileName, type SpawnInput } from "./spawn";
import { taskFromText } from "./task-notes";

/**
 * The writes behind a tick and a reschedule, with no React and no
 * query cache in reach. The in-app tick and the notification buttons
 * both call them, so a button on a killed app writes the same note a
 * tap in the list does.
 */

/** A task whose frontmatter read. */
export type ReadTask = TaskItem & { data: WorkData };

/** A write's fresh read, and the note it left behind. Equal when it wrote nothing. */
export type PatchedTask = { before: ReadTask; after: TaskItem };

/** How many times a patch reads a note again before it gives up. */
export const PATCH_TRIES = 3;

export function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** One task note's text, read as the patch's base row. */
function taskIn(base: TaskItem, text: string): ReadTask {
  const fresh = taskFromText(base, text);
  if (fresh?.data == null) {
    throw new Error(`${base.fileName} has no readable frontmatter`);
  }
  return { ...fresh, data: fresh.data };
}

/**
 * Read the note, apply a change to that text, and write only while the
 * file still holds the text read. Another app can land between the read
 * and the write, and the check sees it. The change is applied again to
 * the new text, up to three tries, and the third failure is the
 * write's failure. A change that leaves the text as it was writes
 * nothing, so a replay is safe.
 */
export async function patchTaskText(
  adapter: VaultWriter,
  base: TaskItem,
  change: (task: ReadTask) => string | null,
): Promise<PatchedTask> {
  for (let attempt = 1; attempt <= PATCH_TRIES; attempt += 1) {
    const before = taskIn(base, await adapter.read(base.uri));
    const next = change(before);
    if (next == null || next === before.text) {
      return { before, after: before };
    }
    try {
      await writeNoteIfUnchanged(adapter, base.uri, before.text, next);
      return { before, after: taskFromText(before, next) ?? { ...before, text: next } };
    } catch (error) {
      if (!(error instanceof NoteChangedError) || attempt === PATCH_TRIES) {
        throw error;
      }
    }
  }
  throw new Error("the patch made no attempt");
}

/**
 * Patch a task note's frontmatter with an end state. Every field is set,
 * never flipped, so a retry or a replayed press writes the same note.
 * This is the one write for a task note's frontmatter. A failed try
 * costs no parse, because the patch is applied to the text alone.
 */
export async function patchTaskNote(
  adapter: VaultWriter,
  base: TaskItem,
  patch: WorkPatch,
): Promise<PatchedTask> {
  for (let attempt = 1; attempt <= PATCH_TRIES; attempt += 1) {
    const text = await adapter.read(base.uri);
    const next = applyPatchText(text, patch);
    if (next === text) {
      const task = taskIn(base, text);
      return { before: task, after: task };
    }
    try {
      await writeNoteIfUnchanged(adapter, base.uri, text, next);
      return { before: taskIn(base, text), after: taskIn(base, next) };
    } catch (error) {
      if (!(error instanceof NoteChangedError) || attempt === PATCH_TRIES) {
        throw error;
      }
    }
  }
  throw new Error("the patch made no attempt");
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
export function spawnInput(
  task: TaskItem,
  due: string,
  now: Date = new Date(),
): SpawnInput {
  const data = task.data;
  const series =
    data != null && "series" in data
      ? ((data as { series?: string | null }).series ?? null)
      : null;
  // A quest's rule follows the day it was ticked, because the tick
  // moved its due there. A task's follows its stored due.
  const anchor = isOptional(task) ? tickedDue(task, now) : (data?.due ?? null);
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
  rows?: readonly TaskItem[];
  /** The moment the tick counts from. Defaults to now. */
  at?: Date;
};


/**
 * Complete a task as the list's tick does. The write checks the file
 * still holds the text it was read from, because a button and a tick
 * can reach the same note from two queues. The next occurrence comes
 * first: a failed create leaves the series as it was. A failed
 * completion takes the new note back, so the worst case is two open
 * occurrences, never a lost series (ADR 0027).
 */
export function completeTask(
  adapter: VaultWriter,
  before: ReadTask,
  options: CompleteOptions,
): Promise<Completion> {
  const at = options.at ?? new Date();
  // A quest tick writes the day it was ticked before the next note is
  // made, so a skipped weekly quest lands on today and spawns next
  // week's. An evergreen is optional too, but it has no due to move.
  const moved =
    kindOf(before) === "quests" ? { due: tickedDue(before, at) } : {};
  return settleTask(
    adapter,
    before,
    { completed: nowStamp(), status: statusFor(before, "done"), ...moved },
    options,
    at,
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
  adapter: VaultWriter,
  before: ReadTask,
  options: CompleteOptions,
): Promise<Completion> {
  const patch: WorkPatch =
    rulesOf(before)?.ends === "status"
      ? { status: "[[dropped]]" }
      : { kind: "[[deeds]]", status: "[[dropped]]" };
  return settleTask(adapter, before, patch, options, options.at ?? new Date());
}

type Look = { rows: readonly TaskItem[]; at: Date };

export function endedAt(task: TaskItem): Date | null {
  const completed = task.data?.completed;
  return completed == null ? null : (parseStoredDate(completed)?.date ?? null);
}

export function expectedNext(task: TaskItem, at: Date): Expected | null {
  const when = endedAt(task) ?? at;
  const due = nextDue(task, when);
  if (due == null) {
    return null;
  }
  const input = spawnInput(task, due, when);
  return {
    fileName: spawnFileName(input.title, due, new Set()),
    text: spawnContent(input, nowStamp()),
  };
}

export async function findNextNotes(
  adapter: VaultReader,
  task: TaskItem,
  { rows, at }: Look,
): Promise<NextNotes> {
  return nextNotesOf(adapter, task, rows, expectedNext(task, at));
}

async function seriesGoesOn(
  adapter: VaultReader,
  notes: readonly TaskItem[],
  look: Look,
  seen: ReadonlySet<string> = new Set(),
): Promise<boolean> {
  const fresh = notes.filter(({ uri }) => !seen.has(uri));
  if (fresh.some((note) => endOf(note) === "open")) {
    return true;
  }
  const walked = new Set([...seen, ...fresh.map(({ uri }) => uri)]);
  for (const note of fresh) {
    const { proven: after } = await findNextNotes(adapter, note, look);
    if (await seriesGoesOn(adapter, after, look, walked)) {
      return true;
    }
  }
  return false;
}

async function findNextNote(
  adapter: VaultReader,
  task: TaskItem,
  look: Look,
): Promise<{ found: TaskItem | null; names: ReadonlySet<string> }> {
  const { proven, names } = await findNextNotes(adapter, task, look);
  const expected = expectedNext(task, look.at);
  const found =
    proven.find((note) => endOf(note) === "open") ??
    proven.find((note) => expected != null && isNamedAs(note, expected.fileName));
  if (found != null || proven.length === 0) {
    return { found: found ?? null, names };
  }
  return { found: (await seriesGoesOn(adapter, proven, look)) ? proven[0] : null, names };
}

export async function findSuccessor(
  adapter: VaultReader,
  task: TaskItem,
  at: Date,
): Promise<TaskItem | null> {
  return (await findNextNote(adapter, task, { rows: [], at })).found;
}

export async function patchEnd(
  adapter: VaultWriter,
  base: TaskItem,
  patch: WorkPatch,
): Promise<PatchedTask> {
  const written = await patchTaskNote(adapter, base, patch);
  followMadeNote(base.uri, written.before.text, written.after.text);
  return written;
}

async function holdBeforeCompletion(): Promise<void> {
  const ms = tickPauseMs();
  if (ms > 0) {
    await new Promise<void>((resolve) => setTimeout(resolve, ms));
  }
}

async function settleTask(
  adapter: VaultWriter,
  before: ReadTask,
  patch: WorkPatch,
  options: CompleteOptions,
  at: Date,
): Promise<Completion> {
  const due = options.spawn ? nextDue(before, at) : null;
  if (due == null) {
    const written = await patchEnd(adapter, before, patch);
    return { before: written.before, after: written.after };
  }
  const input = spawnInput(before, due, at);
  const { found, names } = await findNextNote(adapter, before, {
    rows: options.rows ?? [],
    at,
  });
  if (found != null) {
    const written = await patchEnd(adapter, before, patch);
    return { before: written.before, after: written.after, successor: found };
  }
  const taken = new Set([...options.taken, ...names]);
  const created = await createNote(
    adapter,
    adapter.parentOf(before.uri),
    spawnFileName(input.title, due, taken),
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
  keepMadeNote(before, successor, contentHash(created.text));
  await holdBeforeCompletion();
  try {
    const written = await patchEnd(adapter, before, patch);
    return { before: written.before, after: written.after, successor };
  } catch (error) {
    try {
      await adapter.remove(created.uri);
      forgetNote(created.uri);
    } catch (removal) {
      throw new SuccessorKeptError(error, removal, successor);
    }
    throw error;
  }
}

export type Rescheduled = { before: ReadTask; after: TaskItem };

/**
 * Move a task to a target moment: `due` and its one reminder both go to
 * `target`, a stored datetime, so the alarm rings then. The patch reads
 * the note fresh and checks it. A month-end rule keeps its day with the
 * new due (ADR 0042).
 */
export function rescheduleTask(
  adapter: VaultWriter,
  before: ReadTask,
  target: string,
): Promise<Rescheduled> {
  return patchTaskText(adapter, before, (task) => {
    let text = updateProperty(task.text, "due", target);
    const { recurrence, due } = task.data;
    if (recurrence != null) {
      const moved = due?.slice(0, 10) !== target.slice(0, 10);
      text = updateProperty(
        text,
        "recurrence",
        monthEndRule(recurrence, target, moved),
      );
    }
    text = setBlockList(text, "reminders", [target]);
    return healDeedKind(text);
  });
}
