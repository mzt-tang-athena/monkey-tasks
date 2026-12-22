import { taskIsDone } from "@mzt-tang-athena/schemas";
import {
  addDays,
  dayOfWeek,
  formatLocal,
  formatTime,
  isoOf,
  parseStoredDate,
  startOfDay,
} from "@/utils/dates";
import type { TaskItem } from "@/types/task";
import type { WeekStart } from "@/lib/settings";
import { occursOn } from "@/lib/recurrence";
import { isOptional, showsOn } from "@/lib/work-rules";
import { MONTHS, MONTHS_SHORT, WEEKDAYS } from "@/features/planner/lib/labels";

/*
 * The planner's pure domain layer: the source vocabulary, the period
 * arithmetic, the day filters, and the due-string builders. Nothing
 * here touches React, the store, or a module-level screen value, so
 * the rules can be tested without mounting the route.
 */

type Mode = "day" | "week" | "month";

/** Where the bottom list's tasks come from. */
type Source = "due-period" | "Focus" | "Main";
const SOURCES: Source[] = ["due-period", "Focus", "Main"];

export type { Mode, Source };
export { SOURCES };

/** The source cycle: due period, then each named list, then back. */
export function nextSource(source: Source): Source {
  return SOURCES[(SOURCES.indexOf(source) + 1) % SOURCES.length];
}

/**
 * The source toggle's text. A due period names the period on screen:
 * "Due today", "Due tomorrow", "Due Wed, 28 Oct", "Due this week",
 * "Due 8 to 14 Nov", "Due this month" or "Due November". A year shows
 * only when it differs from today's. A named list shows its own name.
 */
export function sourceLabel(
  source: Source,
  mode: Mode,
  day: Date,
  today: Date,
  weekStart: WeekStart,
): string {
  if (source !== "due-period") {
    return source;
  }
  if (mode === "day") {
    return `Due ${dayName(day, today)}`;
  }
  if (mode === "week") {
    return `Due ${weekName(day, today, weekStart)}`;
  }
  return `Due ${monthName(day, today)}`;
}

/** The year, spaced for a label, when it differs from today's. */
function yearSuffix(day: Date, today: Date): string {
  return day.getFullYear() === today.getFullYear() ? "" : ` ${day.getFullYear()}`;
}

function dayName(day: Date, today: Date): string {
  const apart = dayIndexBetween(
    startOfDay(today).getTime(),
    startOfDay(day).getTime(),
  );
  if (apart === 0) {
    return "today";
  }
  if (apart === 1) {
    return "tomorrow";
  }
  if (apart === -1) {
    return "yesterday";
  }
  return `${WEEKDAYS[day.getDay()]}, ${day.getDate()} ${MONTHS_SHORT[day.getMonth()]}${yearSuffix(day, today)}`;
}

function weekName(day: Date, today: Date, weekStart: WeekStart): string {
  const first = startOfWeek(day, weekStart);
  if (first.getTime() === startOfDay(startOfWeek(today, weekStart)).getTime()) {
    return "this week";
  }
  const last = addDays(first, 6);
  const from = `${first.getDate()} ${MONTHS_SHORT[first.getMonth()]}`;
  const to = `${last.getDate()} ${MONTHS_SHORT[last.getMonth()]}`;
  const range =
    first.getMonth() === last.getMonth()
      ? `${first.getDate()} to ${to}`
      : `${from} to ${to}`;
  return `${range}${yearSuffix(last, today)}`;
}

function monthName(day: Date, today: Date): string {
  if (
    day.getFullYear() === today.getFullYear() &&
    day.getMonth() === today.getMonth()
  ) {
    return "this month";
  }
  return `${MONTHS[day.getMonth()]}${yearSuffix(day, today)}`;
}

/**
 * Week foot pills: every open owed task of the chosen source, dated or
 * not - dragging moves a date, it never removes membership. A quest
 * already has its day, so the placement pool leaves it to the boxes.
 */
export function pillsForSource(
  tasks: TaskItem[],
  source: Source,
  weekStart: Date,
): TaskItem[] {
  const startIso = isoOf(weekStart);
  const endIso = isoOf(addDays(weekStart, 6));
  const open = tasks.filter((task) => !isDone(task) && !isOptional(task));
  if (source === "due-period") {
    return sortOpenFirst(
      open.filter(
        (task) =>
          task.data?.due == null ||
          (task.data.due.slice(0, 10) >= startIso &&
            task.data.due.slice(0, 10) <= endIso),
      ),
    );
  }
  return sortOpenFirst(open.filter((task) => inSourceList(task, source)));
}

export function inSourceList(task: TaskItem, list: string): boolean {
  // A named source is a list surface, so a deed stays off it. The
  // planner still shows a dated deed on its day.
  if (!showsOn(task, "lists")) {
    return false;
  }
  if (list === "Main") {
    return task.data == null || task.data.list == null;
  }
  return task.data?.list === `[[${list}]]`;
}

/** A task is done exactly per the contracts rule. */
export function isDone(task: TaskItem): boolean {
  return task.data == null ? false : taskIsDone(task.data);
}

/** Whole-day index between two epoch times, DST-proof. */
export function dayIndexBetween(fromMs: number, toMs: number): number {
  return Math.round((toMs - fromMs) / 86400000);
}

/**
 * The lazy-follow rule for the period rails. A rail sits anchored to
 * today; when the selected period walks off its end, the rail slides
 * just enough that the selection lands on the edge cell: last when
 * moving forward, first when moving backward.
 */
export function railStartIdx(
  anchorIdx: number,
  selIdx: number,
  count: number,
): number {
  if (selIdx > anchorIdx + count - 1) {
    return selIdx - (count - 1);
  }
  if (selIdx < anchorIdx) {
    return selIdx;
  }
  return anchorIdx;
}

/** Open tasks first, by due time, then completed ones behind them.
    Decorate-time parse: sorting re-parses nothing per comparison. */
export function sortOpenFirst(items: TaskItem[]): TaskItem[] {
  const stamp = (task: TaskItem): number =>
    task.data?.due ? (parseStoredDate(task.data.due)?.date.getTime() ?? 0) : 0;
  const stamped = items.map((task) => ({ task, time: stamp(task) }));
  const byTime = (a: { task: TaskItem; time: number }, b: { task: TaskItem; time: number }) =>
    a.time - b.time || a.task.name.localeCompare(b.task.name);
  return [
    ...stamped
      .filter((entry) => !isDone(entry.task))
      .sort(byTime)
      .map((entry) => entry.task),
    ...stamped
      .filter((entry) => isDone(entry.task))
      .sort(byTime)
      .map((entry) => entry.task),
  ];
}

/** One day's tasks in the order the day runs: all day tasks first, by
    name, then timed ones by time of day. A recurring task sorts by its
    own time of day, so its occurrence lands among the day's times, not
    by the day it is stored on. */
export function sortByTimeOfDay(items: TaskItem[]): TaskItem[] {
  const minutes = (task: TaskItem): number => {
    const due = task.data?.due ? parseStoredDate(task.data.due) : null;
    return due?.hasTime ? due.date.getHours() * 60 + due.date.getMinutes() : -1;
  };
  return items
    .map((task) => ({ task, at: minutes(task) }))
    .sort((a, b) => a.at - b.at || a.task.name.localeCompare(b.task.name))
    .map((entry) => entry.task);
}

/** The open tasks touching the day: due that day, or an occurrence
    their rule puts there. */
export function tasksForDay(tasks: TaskItem[], day: Date): TaskItem[] {
  return tasks.filter((task) => !isDone(task) && occursOn(task, day));
}

/** Every task touching the day, completed ones included. */
export function tasksForDayAll(tasks: TaskItem[], day: Date): TaskItem[] {
  return tasks.filter((task) => occursOn(task, day));
}

export function hasTime(task: TaskItem): boolean {
  return task.data?.due
    ? (parseStoredDate(task.data.due)?.hasTime ?? false)
    : false;
}

export function timeOf(task: TaskItem): string {
  const due = task.data?.due ? parseStoredDate(task.data.due) : null;
  if (!due) {
    return "";
  }
  return formatTime(due.date);
}

export function hourOf(task: TaskItem): number | null {
  const due = task.data?.due ? parseStoredDate(task.data.due) : null;
  return due?.hasTime ? due.date.getHours() : null;
}

export function minuteOf(task: TaskItem): number {
  const due = task.data?.due ? parseStoredDate(task.data.due) : null;
  return due?.date.getMinutes() ?? 0;
}

/**
 * The due string a timeline drop writes: the shown day at the
 * slot's hour, keeping the task's own minute.
 */
export function withTime(
  day: Date,
  hour: number,
  minute = 0,
): string {
  return formatLocal(
    new Date(day.getFullYear(), day.getMonth(), day.getDate(), hour, minute),
    true,
  );
}

/**
 * The due string an all-day move writes: the target day with the
 * task's previous time of day when it had one.
 */
export function withKeptTime(
  day: Date,
  previous: { date: Date; hasTime: boolean } | null,
): string {
  if (!previous?.hasTime) {
    return formatLocal(day, false);
  }
  return formatLocal(
    new Date(
      day.getFullYear(),
      day.getMonth(),
      day.getDate(),
      previous.date.getHours(),
      previous.date.getMinutes(),
    ),
    true,
  );
}

/** The first day of the week holding date, by the week-start setting. */
export function startOfWeek(date: Date, weekStart: WeekStart): Date {
  return addDays(date, -dayOfWeek(date, weekStart));
}

/** The first of the month holding date. */
export function startOfMonth(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), 1);
}

/*
 * The URL contract: the route names a mode and a day, so a link can
 * open the planner on any period. Params arrive as strings, or as a
 * string array when the key repeats, so both shapes are accepted.
 */

/** The mode a URL param names; absence and unknown values mean day. */
export function parseMode(value: string | string[] | undefined): Mode {
  const raw = Array.isArray(value) ? value[0] : value;
  return raw === "week" || raw === "month" ? raw : "day";
}

/** The day a URL param names: local midnight, or null when it names no
    real date. */
export function parsePlannerDay(
  value: string | string[] | undefined,
): Date | null {
  const raw = Array.isArray(value) ? value[0] : value;
  const parsed = raw == null ? null : parseStoredDate(raw);
  return parsed != null && !parsed.hasTime ? parsed.date : null;
}

/** The day param a route writes: the plain calendar date. */
export function plannerDayParam(day: Date): string {
  return isoOf(day);
}

/** The ISO week number of the week holding date. */
export function isoWeek(date: Date): number {
  const probe = startOfDay(date);
  probe.setDate(probe.getDate() + 3 - ((probe.getDay() + 6) % 7));
  const firstThu = new Date(probe.getFullYear(), 0, 4);
  firstThu.setDate(firstThu.getDate() - ((firstThu.getDay() + 6) % 7));
  return (
    1 +
    Math.round((probe.getTime() - firstThu.getTime()) / (7 * 86400000))
  );
}
