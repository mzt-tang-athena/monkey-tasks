import type { WorkKind } from "@monkey-tasks/schemas";
import type { TaskItem } from "@/types/task";

/**
 * One table of rules per work kind, per contracts ADR
 * `20261130-work-notes-name-their-kind`. A note's `kind` decides what
 * it is, never its status or its folder.
 *
 * - `owed` decides whether the note is a commitment. A quest is
 *   optional: the operator may skip it, and nothing goes wrong.
 * - `ends` says how a note of the kind finishes: a task ticks, a deed
 *   takes a status, a quest or series never ends.
 * - `shows` says which surfaces list the kind. A kind that shows
 *   nowhere still parses, but the app keeps no row for it.
 */
export type WorkSurface = "lists" | "today" | "board" | "planner";

export type WorkEnds = "tick" | "status" | "never";

export type WorkRules = {
  owed: boolean;
  ends: WorkEnds;
  shows: Record<WorkSurface, boolean>;
};

export const WORK_RULES: Record<WorkKind, WorkRules> = {
  tasks: {
    owed: true,
    ends: "tick",
    shows: { lists: true, today: true, board: false, planner: true },
  },
  deeds: {
    owed: true,
    ends: "status",
    shows: { lists: false, today: false, board: true, planner: true },
  },
  quests: {
    owed: false,
    ends: "never",
    shows: { lists: false, today: true, board: false, planner: true },
  },
  series: {
    owed: false,
    ends: "never",
    shows: { lists: false, today: false, board: false, planner: false },
  },
};

/** The kind a note carries, or null when it has none. */
export function kindOf(item: TaskItem): WorkKind | null {
  const kind = item.data?.kind;
  switch (kind) {
    case "[[tasks]]":
      return "tasks";
    case "[[deeds]]":
      return "deeds";
    case "[[quests]]":
      return "quests";
    default:
      return null;
  }
}

export function rulesOf(item: TaskItem): WorkRules | null {
  const kind = kindOf(item);
  return kind == null ? null : WORK_RULES[kind];
}

/**
 * The one question every surface asks about owed versus optional.
 * A note with no kind reads as owed, so a repair row is never hidden
 * as optional.
 */
export function isOptional(item: TaskItem): boolean {
  return rulesOf(item)?.owed === false;
}

/** Whether the app keeps a row for the kind at all. */
export function keepsRow(kind: WorkKind | null): boolean {
  return kind == null || Object.values(WORK_RULES[kind].shows).some(Boolean);
}

/**
 * Whether a surface lists the row. A note whose frontmatter failed has
 * no kind, and still reaches the list surfaces so its repair row is
 * reachable; the board only ever holds a deed.
 */
export function showsOn(item: TaskItem, surface: WorkSurface): boolean {
  const rules = rulesOf(item);
  if (rules == null) {
    return surface === "lists" || surface === "today";
  }
  return rules.shows[surface];
}
