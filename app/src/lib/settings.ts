import { Platform } from "react-native";
import { File, Paths } from "expo-file-system";
import { tickSounds, type TickSound } from "@/lib/tick-sounds";
import { THEMES, type ThemeName } from "@/theme/tokens";

/**
 * App settings. They live in app-internal storage - web local
 * storage, or one JSON file in the app's documents directory on
 * native - never in the vault.
 */
export type TaskForm = "rows" | "pills";
export type SortMode = "due" | "manual";
/** Week mode's body: day boxes in pairs, or seven stacked rows. */
export type WeekLayout = "spread" | "rows";
/** The first day of the week, on every week-ordered surface. */
export type WeekStart = "monday" | "sunday";
/** A built-in list's switch: its tab shows, or it stays out. */
export type Toggle = "on" | "off";
/** The Inbox's card layout: one full-width column, or two. */
export type InboxColumns = "one" | "two";

/** The name each sort order shows on screen. */
export const SORT_LABELS: Record<SortMode, string> = {
  due: "Due date",
  manual: "My order",
};

export type Settings = {
  /** The planner's bottom section: rows or chips. */
  taskForm: TaskForm;
  /** The Lists screen's order: by due time, or the manual order. */
  sortMode: SortMode;
  /** The active palette name. */
  theme: ThemeName;
  /** Week mode's body: day boxes in pairs, or seven stacked rows. */
  weekView: WeekLayout;
  /** The day a week starts on: Monday, or Sunday. */
  weekStart: WeekStart;
  /** The Today list's tab. It starts on (ADR 20261125-today-list). */
  todayList: Toggle;
  /** The Board's tab. It starts off (ADR 20261125-deed-board-is-the-kanban-list). */
  boardList: Toggle;
  /** The Inbox cards: one column or two. */
  inboxColumns: InboxColumns;
  /** The planner's task half: "off" hides it, so the calendar fills the screen. */
  plannerTasks: Toggle;
  /** Quests in the planner and Today. They start on. */
  showQuests: Toggle;
  /** The planner's evergreen strip. It starts on. */
  showEvergreens: Toggle;
  tickSound: TickSound;
};

const DEFAULTS: Settings = {
  taskForm: "rows",
  sortMode: "manual",
  theme: "budget",
  weekView: "spread",
  weekStart: "monday",
  todayList: "on",
  boardList: "off",
  inboxColumns: "two",
  plannerTasks: "on",
  showQuests: "on",
  showEvergreens: "on",
  tickSound: "wood",
};

const LOCAL_KEYS: Record<keyof Settings, string> = {
  taskForm: "monkey-tasks.task-form",
  sortMode: "monkey-tasks.sort-mode",
  theme: "monkey-tasks.theme",
  weekView: "monkey-tasks.week-view",
  weekStart: "monkey-tasks.week-start",
  todayList: "monkey-tasks.today-list",
  boardList: "monkey-tasks.board-list",
  inboxColumns: "monkey-tasks.inbox-columns",
  plannerTasks: "monkey-tasks.planner-tasks",
  showQuests: "monkey-tasks.show-quests",
  showEvergreens: "monkey-tasks.show-evergreens",
  tickSound: "monkey-tasks.tick-sound",
};

const FILE_NAME = "monkey-tasks-settings.json";

function readNative(): Partial<Settings> {
  try {
    const file = new File(Paths.document, FILE_NAME);
    if (!file.exists) {
      return {};
    }
    const parsed: unknown = JSON.parse(file.textSync());
    return parsed != null && typeof parsed === "object"
      ? (parsed as Partial<Settings>)
      : {};
  } catch {
    // Missing or unreadable file: fall back to the defaults.
    return {};
  }
}

function writeNative(next: Settings): void {
  try {
    new File(Paths.document, FILE_NAME).writeSync(JSON.stringify(next));
  } catch {
    // Ignore: the setting just does not persist this time.
  }
}

function pick<K extends keyof Settings>(
  key: K,
  value: unknown,
): Settings[K] | null {
  const allowed: Record<keyof Settings, readonly string[]> = {
    taskForm: ["rows", "pills"],
    sortMode: ["due", "manual"],
    theme: Object.keys(THEMES),
    weekView: ["spread", "rows"],
    weekStart: ["monday", "sunday"],
    todayList: ["on", "off"],
    boardList: ["on", "off"],
    inboxColumns: ["one", "two"],
    plannerTasks: ["on", "off"],
    showQuests: ["on", "off"],
    showEvergreens: ["on", "off"],
    tickSound: tickSounds.map(({ key }) => key),
  };
  return typeof value === "string" && allowed[key].includes(value)
    ? (value as Settings[K])
    : null;
}

/** Every setting, with defaults for whatever is missing. */
export function loadSettings(): Settings {
  const saved: Partial<Settings> =
    Platform.OS === "web"
      ? Object.fromEntries(
          (Object.keys(LOCAL_KEYS) as (keyof Settings)[]).flatMap((key) => {
            try {
              const value = globalThis.localStorage?.getItem(LOCAL_KEYS[key]);
              return value == null ? [] : [[key, value]];
            } catch {
              return [];
            }
          }),
        )
      : readNative();
  const next = { ...DEFAULTS };
  for (const key of Object.keys(DEFAULTS) as (keyof Settings)[]) {
    const value = pick(key, saved[key]);
    if (value != null) {
      Object.assign(next, { [key]: value });
    }
  }
  return next;
}

/** Persist one setting; the others keep their value. */
export function saveSetting<K extends keyof Settings>(
  key: K,
  value: Settings[K],
): void {
  if (Platform.OS === "web") {
    try {
      globalThis.localStorage?.setItem(LOCAL_KEYS[key], value);
    } catch {
      // Ignore: the setting just does not persist this time.
    }
    return;
  }
  writeNative({ ...loadSettings(), [key]: value });
}
