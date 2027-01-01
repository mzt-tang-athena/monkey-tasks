import type { WorkKind } from "@mzt-tang-athena/schemas";
import type { TaskItem } from "@/types/task";
import { formatLocal, parseStoredDate } from "@/utils/dates";
import { kindOf } from "@/lib/work-rules";
import { remap, type BlockKey } from "@/lib/journal/address";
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
export function minuteOf(time: string): number {
  const [hours, minutes] = time.split(":").map(Number);
  return hours * 60 + (minutes ?? 0);
}

/**
 * The page's timeline: the note's blocks in file order, with each timed
 * tick after the last block whose time is at or before it. A tick before
 * every block leads the page. The note's order is the page's order, so a
 * block written late in Obsidian stays where the note has it. A block's
 * `ordinal` stays its place in the note, so a tick between two blocks
 * moves neither target.
 */
export function timelineOf(
  blocks: JournalBlock[],
  timed: DoneTask[],
): TimelineItem[] {
  const after: DoneTask[][] = blocks.map(() => []);
  const lead: DoneTask[] = [];
  for (const row of timed) {
    const at = minuteOf(row.time ?? "00:00");
    let slot = -1;
    blocks.forEach((block, ordinal) => {
      if (minuteOf(block.time) <= at) {
        slot = ordinal;
      }
    });
    (slot < 0 ? lead : after[slot]).push(row);
  }
  const done = (row: DoneTask): TimelineItem => ({ kind: "done", row });
  return [
    ...lead.map(done),
    ...blocks.flatMap((block, ordinal): TimelineItem[] => [
      { kind: "block", ordinal, block },
      ...after[ordinal].map(done),
    ]),
  ];
}

/**
 * The page's order as it stood when a line opened. A line that is open
 * never has the rows above it move, so the page keeps this order for
 * the whole session and settles into the real one when it closes.
 */
export type Layout = {
  /** The note's blocks when the session opened, in note order. */
  blocks: BlockKey[];
  items: LayoutItem[];
};

type LayoutItem =
  { kind: "block"; ordinal: number } | { kind: "done"; row: DoneTask };

/** The order on screen now, kept for a session. */
export function layoutOf(timeline: TimelineItem[]): Layout {
  const blocks = timeline.flatMap((item) =>
    item.kind === "block"
      ? [{ time: item.block.time, raw: item.block.raw }]
      : [],
  );
  const items = timeline.map((item): LayoutItem =>
    item.kind === "block"
      ? { kind: "block", ordinal: item.ordinal }
      : { kind: "done", row: item.row },
  );
  return { blocks, items };
}

/**
 * The kept order, with the note's blocks as they read now. Each place
 * follows the block it held, not the count before it, so a block
 * another app adds above moves nothing on the page. A block the session
 * wrote, or one another app added, joins at the end, where its line
 * opened, whatever time it carries. A block that is gone leaves its
 * place.
 */
export function keptTimeline(
  layout: Layout,
  blocks: JournalBlock[],
): TimelineItem[] {
  const moved = remap(layout.blocks, blocks);
  const kept = layout.items.flatMap((item): TimelineItem[] => {
    if (item.kind === "done") {
      return [item];
    }
    const at = moved.get(item.ordinal);
    if (at == null) {
      return [];
    }
    const block = blocks[at];
    return block == null ? [] : [{ kind: "block", ordinal: at, block }];
  });
  const held = new Set(moved.values());
  const written = blocks.flatMap((block, ordinal): TimelineItem[] =>
    held.has(ordinal) ? [] : [{ kind: "block", ordinal, block }],
  );
  return [...kept, ...written];
}

/**
 * The timeline split around the field that edits block `ordinal`: the
 * rows above it and the rows below it. Everything the page holds stays
 * in exactly one slot, so a tap on another line never reorders it.
 */
export function splitTimeline<Item extends TimelineItem | { kind: "run" }>(
  items: Item[],
  ordinal: number | null,
): { above: Item[]; below: Item[] } {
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
