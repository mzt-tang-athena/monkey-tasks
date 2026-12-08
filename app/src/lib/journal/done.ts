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
  blocks: LayoutBlock[];
  items: LayoutItem[];
};

/** One block as the layout holds it: its time and its lines. */
export type LayoutBlock = { time: string; raw: string };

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
 * Where the block a session edits sits now, as the layout holds it. The
 * block keeps its place while another app adds one above, so the field
 * stays on the line the operator tapped. Null when the layout never
 * held that block, so the caller can read the note itself.
 */
export function keptPlace(
  layout: Layout,
  blocks: JournalBlock[],
  ordinal: number,
  time: string,
): number | null {
  if (layout.blocks[ordinal]?.time !== time) {
    return null;
  }
  return remap(layout.blocks, blocks).get(ordinal) ?? null;
}

/**
 * Where each block the layout held sits now. A block is the one with
 * the same lines, so an edit to it still finds it. A block another app
 * edited reads differently, so the blocks left over between two found
 * ones pair by their time. Whatever is left is new to the note.
 */
function remap(
  before: LayoutBlock[],
  after: JournalBlock[],
): Map<number, number> {
  const raws = before.map((block) => block.raw);
  const now = after.map((block) => block.raw);
  const moved = new Map<number, number>();
  let start: [number, number] = [0, 0];
  const bounds: [number, number][] = [
    ...commonRun(raws, now),
    [raws.length, now.length],
  ];
  for (const [oldAt, newAt] of bounds) {
    pairByTime(before, after, start, [oldAt, newAt], moved);
    if (oldAt < raws.length) {
      moved.set(oldAt, newAt);
    }
    start = [oldAt + 1, newAt + 1];
  }
  return moved;
}

/** The blocks between two found ones, paired by time and in order. */
function pairByTime(
  before: LayoutBlock[],
  after: JournalBlock[],
  start: [number, number],
  end: [number, number],
  moved: Map<number, number>,
): void {
  const taken = new Set<number>();
  for (let old = start[0]; old < end[0]; old += 1) {
    for (let now = start[1]; now < end[1]; now += 1) {
      if (!taken.has(now) && after[now].time === before[old].time) {
        taken.add(now);
        moved.set(old, now);
        break;
      }
    }
  }
}

/** The pairs of equal lines that keep the longest run in order. */
function commonRun(before: string[], after: string[]): [number, number][] {
  const width = after.length + 1;
  const common: number[] = new Array((before.length + 1) * width).fill(0);
  for (let row = before.length - 1; row >= 0; row -= 1) {
    for (let column = after.length - 1; column >= 0; column -= 1) {
      common[row * width + column] =
        before[row] === after[column]
          ? common[(row + 1) * width + column + 1] + 1
          : Math.max(
              common[(row + 1) * width + column],
              common[row * width + column + 1],
            );
    }
  }
  const pairs: [number, number][] = [];
  let row = 0;
  let column = 0;
  while (row < before.length && column < after.length) {
    if (before[row] === after[column]) {
      pairs.push([row, column]);
      row += 1;
      column += 1;
    } else if (
      common[(row + 1) * width + column] >= common[row * width + column + 1]
    ) {
      row += 1;
    } else {
      column += 1;
    }
  }
  return pairs;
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
