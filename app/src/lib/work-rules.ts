import type { WorkKind } from "@monkey-tasks/schemas";
import type { TaskItem } from "@/types/task";

/**
 * One table of rules per work kind, per contracts ADR
 * `20261130-work-notes-name-their-kind`. A note's `kind` decides what
 * it is, never its status or its folder.
 *
 * - `owed` decides whether the app keeps a row for the kind. A quest or
 *   a series parses, then stays out of every surface until its planner
 *   ticket.
 * - `ends` says how a note of the kind finishes: a task ticks, a deed
 *   takes a status, a quest or series never ends.
 * - `shows` says which surfaces list the kind.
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
    shows: { lists: false, today: false, board: false, planner: false },
  },
  series: {
    owed: false,
    ends: "never",
    shows: { lists: false, today: false, board: false, planner: false },
  },
};

/** The kind a loaded row carries: the app only keeps owed work. */
export function kindOf(item: TaskItem): "tasks" | "deeds" | null {
  const kind = item.data?.kind;
  if (kind === "[[tasks]]") {
    return "tasks";
  }
  if (kind === "[[deeds]]") {
    return "deeds";
  }
  return null;
}

export function rulesOf(item: TaskItem): WorkRules | null {
  const kind = kindOf(item);
  return kind == null ? null : WORK_RULES[kind];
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
