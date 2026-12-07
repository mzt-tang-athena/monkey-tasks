import type { TaskItem } from "@/types/task";
import type { WeekLayout, WeekStart } from "@/lib/settings";
import { isOptional } from "@/lib/work-rules";
import { addDays, isoOf, isSameDay } from "@/utils/dates";
import { spacing, touchTarget } from "@/theme/tokens";
import { startOfWeek, tasksForDay } from "@/features/planner/model";
import { sortDay } from "./day-rows";

/*
 * The week body as data. Both layouts draw the same seven days, and a
 * table says where each day sits in the drop grid. The live week, the
 * swipe preview and the tests all read these functions.
 */

/** One day of the week body, with its open tasks in the order the day
    runs and the slots they take. */
export type WeekDay = {
  date: Date;
  iso: string;
  isToday: boolean;
  isSelected: boolean;
  /** The day's owed tasks, in time order. */
  owed: TaskItem[];
  /** The day's quests, in time order. */
  quests: TaskItem[];
  /** The chips the box draws: owed first, then quests. */
  chips: TaskItem[];
  /** Owed tasks with no slot: the "+N" count. */
  hiddenOwed: number;
  /** Quests with no slot: the box leaves a hollow ring. */
  hiddenQuests: number;
};

/** How many chips a day box draws. Every chip has one fixed height, so
    a box holds a known number of them (ADR 0041). */
export const weekChips = 2;

/**
 * The slots a day's chips take. Owed tasks take the slots first, then
 * quests. A quest left without a slot leaves a hollow ring by the
 * date, and the "+N" count names the hidden owed tasks only.
 */
export function weekSlots(
  owed: TaskItem[],
  quests: TaskItem[],
): Pick<WeekDay, "chips" | "hiddenOwed" | "hiddenQuests"> {
  const owedShown = owed.slice(0, weekChips);
  const questsShown = quests.slice(0, weekChips - owedShown.length);
  return {
    chips: [...owedShown, ...questsShown],
    hiddenOwed: owed.length - owedShown.length,
    hiddenQuests: quests.length - questsShown.length,
  };
}

/** The seven days of the selected day's week, in the week's order. */
export function weekDays({
  tasks,
  selected,
  today,
  weekStart,
}: {
  tasks: TaskItem[];
  selected: Date;
  today: Date;
  weekStart: WeekStart;
}): WeekDay[] {
  const start = startOfWeek(selected, weekStart);
  return Array.from({ length: 7 }, (_, offset) => {
    const date = addDays(start, offset);
    const items = sortDay(tasksForDay(tasks, date));
    const owed = items.filter((task) => !isOptional(task));
    const quests = items.filter(isOptional);
    return {
      date,
      iso: isoOf(date),
      isToday: isSameDay(date, today),
      isSelected: isSameDay(date, selected),
      owed,
      quests,
      ...weekSlots(owed, quests),
    };
  });
}

/** What differs between the layouts: the drop grid's shape, which day
    owns each grid cell, and the grid's height in points. */
export type WeekGeometry = {
  columns: number;
  rows: number;
  /** One entry per grid cell, left to right and top to bottom: the
      index of the day that owns it. A day may own more than one. */
  cells: readonly number[];
  height: number;
};

/** A Spread box: a 4pt pad, the 14pt header line, two 18pt chips 4pt
    apart, and room for the hairline border, on the 4pt grid. */
export const spreadBox = { height: 68, gap: spacing.s, header: 14, chip: 18 } as const;

/** A Rows line: one touch target tall. */
export const rowsLine = { height: touchTarget, chip: 24, date: 36 } as const;

export const weekLayouts: Record<WeekLayout, WeekGeometry> = {
  // Sunday with Monday, Tuesday with Wednesday, Thursday with Friday,
  // and Saturday across both columns of the last row.
  spread: {
    columns: 2,
    rows: 4,
    cells: [0, 1, 2, 3, 4, 5, 6, 6],
    height: 4 * spreadBox.height + 3 * spreadBox.gap,
  },
  rows: {
    columns: 1,
    rows: 7,
    cells: [0, 1, 2, 3, 4, 5, 6],
    height: 7 * rowsLine.height,
  },
};

/** One box in a grid row: the day it draws, how many cells it spans,
    and the first cell it owns. */
export type WeekSlot = { day: number; span: number; cell: number };

/** The layout's grid rows, with each run of cells one day owns merged
    into one box. */
export function weekRows(geometry: WeekGeometry): WeekSlot[][] {
  const rows: WeekSlot[][] = [];
  for (let row = 0; row < geometry.rows; row += 1) {
    const slots: WeekSlot[] = [];
    for (let column = 0; column < geometry.columns; column += 1) {
      const cell = row * geometry.columns + column;
      const day = geometry.cells[cell];
      const last = slots.at(-1);
      if (last !== undefined && last.day === day) {
        last.span += 1;
      } else {
        slots.push({ day, span: 1, cell });
      }
    }
    rows.push(slots);
  }
  return rows;
}

/** The drop grid's cells: each cell holds its day's target. Cells one
    day owns hold the same object, so a hover on either rings one box. */
export function weekCells<T>(geometry: WeekGeometry, targets: readonly T[]): T[] {
  return geometry.cells.map((day) => targets[day]);
}
