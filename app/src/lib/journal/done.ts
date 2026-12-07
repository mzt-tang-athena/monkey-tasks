import type { WorkKind } from "@monkey-tasks/schemas";
import type { TaskItem } from "@/types/task";
import { formatLocal, parseStoredDate } from "@/utils/dates";
import { kindOf } from "@/lib/work-rules";
import type { JournalBlock } from "./format";

/**
 * Today's ticked tasks, as the page logs them (ADR
 * 20261127-journal-tap-to-write). A tick writes `completed`, so the log
 * is read from the task store and never from the daily note. Nothing
 * here touches the vault: the screen feeds it the rows and the day.
 */

/**
 * The kinds a tick completes. A task ends with its tick, and a quest is
 * optional but still ticked in the app. A deed ends with a status, so
 * its `completed` is a sidecar to a status change and the Board owns
 * it. A series never has a `completed` field.
 */
const TICKED_KINDS: WorkKind[] = ["tasks", "quests"];

/** One task ticked today, as the page shows it. */
export type DoneTask = {
  /** The store row's id, for the task editor. */
  id: string;
  name: string;
  /** The tick's `HH:MM`, or null when `completed` holds a date alone. */
  time: string | null;
};

/**
 * Today's ticks. A tick with a time sits in the timeline; a tick with a
 * date alone sits in the "Done today" group.
 */
export type DoneLog = {
  timed: DoneTask[];
  dateOnly: DoneTask[];
};

export const NO_DONE: DoneLog = { timed: [], dateOnly: [] };

/** One row of the page's timeline: a block, or a tick. */
export type TimelineItem =
  | { kind: "block"; ordinal: number; block: JournalBlock }
  | { kind: "done"; row: DoneTask };

/** A note ticked on `day`, or null when it is not one. */
function doneTaskOf(task: TaskItem, day: string): DoneTask | null {
  const kind = kindOf(task);
  if (kind == null || !TICKED_KINDS.includes(kind)) {
    return null;
  }
  const completed = task.data?.completed;
  if (completed == null) {
    return null;
  }
  const parsed = parseStoredDate(completed);
  if (parsed == null || formatLocal(parsed.date, false) !== day) {
    return null;
  }
  return {
    id: task.id,
    name: task.name,
    time: parsed.hasTime ? formatLocal(parsed.date, true).slice(11) : null,
  };
}

/**
 * Today's ticks in reading order. A half-done folder move leaves one
 * note in Dock and its copy in the old folder, so two rows can carry
 * one task: the first one wins, and Dock comes first in the read.
 */
export function doneLog(tasks: TaskItem[], day: string): DoneLog {
  const seen = new Set<string>();
  const timed: DoneTask[] = [];
  const dateOnly: DoneTask[] = [];
  for (const task of tasks) {
    const row = doneTaskOf(task, day);
    if (row == null) {
      continue;
    }
    const key = `${row.name}\u0000${row.time ?? ""}`;
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    (row.time == null ? dateOnly : timed).push(row);
  }
  const byName = (a: DoneTask, b: DoneTask) => a.name.localeCompare(b.name);
  const byTime = (a: DoneTask, b: DoneTask) =>
    minuteOf(a.time ?? "00:00") - minuteOf(b.time ?? "00:00") || byName(a, b);
  timed.sort(byTime);
  dateOnly.sort(byName);
  return { timed, dateOnly };
}

/** Minutes into the day, from a time as the note or the store writes it. */
function minuteOf(time: string): number {
  const [hours, minutes] = time.split(":").map(Number);
  return hours * 60 + (minutes ?? 0);
}

/**
 * The page's timeline: the note's blocks and today's timed ticks, by
 * the clock. A tick at the same minute as a block reads after it, so
 * the writing stays above the log. A block's `ordinal` stays its place
 * in the note, so a tick between two blocks moves neither target.
 */
export function timelineOf(
  blocks: JournalBlock[],
  timed: DoneTask[],
): TimelineItem[] {
  type Placed = {
    at: number;
    /** A block reads before a tick at the same minute. */
    rank: number;
    /** The block's place in the note, or 0 for a tick. */
    tie: number;
    name: string;
    item: TimelineItem;
  };
  const placed: Placed[] = [
    ...blocks.map((block, ordinal) => ({
      at: minuteOf(block.time),
      rank: 0,
      tie: ordinal,
      name: "",
      item: { kind: "block", ordinal, block } as TimelineItem,
    })),
    ...timed.map((row) => ({
      at: minuteOf(row.time ?? "00:00"),
      rank: 1,
      tie: 0,
      name: row.name,
      item: { kind: "done", row } as TimelineItem,
    })),
  ];
  placed.sort(
    (a, b) =>
      a.at - b.at ||
      a.rank - b.rank ||
      (a.rank === 1 ? a.name.localeCompare(b.name) : a.tie - b.tie),
  );
  return placed.map((entry) => entry.item);
}

/**
 * The timeline split around the field that edits block `ordinal`: the
 * rows above it and the rows below it. Everything the page holds stays
 * in exactly one slot, so a tap on another line never reorders it.
 */
export function splitTimeline(
  items: TimelineItem[],
  ordinal: number | null,
): { above: TimelineItem[]; below: TimelineItem[] } {
  if (ordinal == null) {
    return { above: items, below: [] };
  }
  const at = items.findIndex(
    (item) => item.kind === "block" && item.ordinal === ordinal,
  );
  if (at < 0) {
    return { above: items, below: [] };
  }
  return { above: items.slice(0, at), below: items.slice(at + 1) };
}
