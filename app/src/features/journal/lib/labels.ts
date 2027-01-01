import type { DoneTask } from "@/lib/journal/done";

/** The heading's words. Parsed from the day string, never from a Date,
    so no timezone can move the day the heading names. */

const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
] as const;

const WEEKDAYS = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
] as const;

export type DayParts = {
  /** "November 2026". */
  month: string;
  /** "Saturday 14". */
  date: string;
};

/** The heading for one `YYYY-MM-DD`. */
export function dayParts(day: string): DayParts {
  const [year, month, date] = day.split("-").map(Number);
  const weekday = new Date(year, month - 1, date).getDay();
  return {
    month: `${MONTHS[month - 1]} ${year}`,
    date: `${WEEKDAYS[weekday]} ${date}`,
  };
}

/** What a screen reader hears for the Food band. */
export function foodName(count: number): string {
  const noun = count === 1 ? "entry" : "entries";
  return count === 0 ? "food today, no entries" : `food today, ${count} ${noun}`;
}

export type FoldWords = { time: string | null; text: string; name: string };

export function foldWords(rows: DoneTask[]): FoldWords {
  const time = rows[0].time;
  const tasks = `${rows.length} ${rows.length === 1 ? "task" : "tasks"}`;
  if (time == null) {
    return { time, text: `Done today  ${rows.length}`, name: `Done today ${tasks}` };
  }
  const text = `${rows.length} done by ${rows[rows.length - 1].time}`;
  return { time, text, name: `${time}, ${text}` };
}

export function savedMessage(days: string[]): string {
  const dates = days.map((day) => dayParts(day).date).join(" and ");
  return `Saved the line you wrote on ${dates}.`;
}

export type ToastText = { message: string; quote?: string };

export function askMessage(line: string, others = 0, day?: string): ToastText {
  const onDay = day == null ? "" : ` for ${dayParts(day).date}`;
  const more = others === 0 ? "" : ` and ${others} more`;
  const named = `"${line}"`;
  const ending = `${onDay}${more}.`;
  return {
    message: `Note may have changed. Retry saves ${named}${ending}`,
    quote: ending === "." ? `${named}.` : named,
  };
}

export function undeletedMessage(line: string, others = 0, day?: string): ToastText {
  const forDay = day == null ? "" : ` for ${dayParts(day).date}`;
  const more = others === 0 ? "" : ` ${others} more ${others === 1 ? "waits" : "wait"}.`;
  const quote = `"${line}".`;
  return {
    message: `Your note${forDay} changed in another app. It still holds ${quote} Delete it by hand.${more}`,
    quote,
  };
}

export function checkMessage([line, ...others]: string[], time: string, day?: string): ToastText {
  const forDay = day == null ? "" : ` for ${dayParts(day).date}`;
  const more = others.length === 0 ? "" : `and ${others.length} more `;
  const quote = `"${line}"`;
  return { message: `Your note${forDay} changed, so check ${quote} ${more}at ${time}.`, quote };
}

/** A failed save, as the toast reads it. */
export function failureMessage(
  error: unknown,
  changed: boolean,
  day?: string,
  otherDays: string[] = [],
): string {
  const forDay = day == null ? "" : ` for ${dayParts(day).date}`;
  const others = otherDays.map((other) => dayParts(other).date).join(" and ");
  const alsoWaiting = others === "" ? "" : ` A line for ${others} also waits.`;
  if (changed) {
    return `Your note${forDay} changed in another app. Retry saves this line to the new version.${alsoWaiting}`;
  }
  const message = error instanceof Error ? error.message : String(error);
  return `Couldn't save the line${forDay}. ${message}${alsoWaiting}`;
}
