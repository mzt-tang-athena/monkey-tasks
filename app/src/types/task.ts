import type {
  AlertWeight,
  DeedFrontmatter,
  QuestFrontmatter,
  SeriesFrontmatter,
  TaskFrontmatter,
  TaskStatus,
} from "@mzt-tang-athena/schemas";

/**
 * An evergreen: a series that makes dated tasks. The loose schema types
 * every key it does not name as `unknown`, so the dated-note fields a
 * row reader touches are named again here, and read as absent.
 */
export type EvergreenData = SeriesFrontmatter &
  Partial<
    Pick<
      TaskFrontmatter,
      | "completed"
      | "reminders"
      | "list"
      | "alert weight"
      | "order"
      | "blocked by"
    >
  >;

/**
 * The frontmatter of a work note the app keeps a row for. A task, a
 * deed and a quest share every field but `status`, which only a deed
 * carries; an evergreen has no date at all. The kind decides which
 * schema read it.
 */
export type WorkData =
  TaskFrontmatter | DeedFrontmatter | QuestFrontmatter | EvergreenData;

/** The link form a work note's `kind` holds. */
export type WorkKindLink =
  "[[tasks]]" | "[[deeds]]" | "[[quests]]" | "[[series]]";

/** A frontmatter change the app may write to a work note. */
export type WorkPatch = Partial<Omit<TaskFrontmatter, "kind" | "status">> & {
  kind?: WorkKindLink;
  status?: TaskStatus | null;
};

export type TaskItem = {
  /**
   * The row's identity for rendering. It is the uri for a note read
   * from the vault, and the provisional string for a capture that is
   * still being written; it stays put when the real uri arrives, so
   * the row keeps its place instead of remounting.
   */
  id: string;
  uri: string;
  /** File name with extension, as SAF reports it. */
  fileName: string;
  /** Display name without extension: the task name. */
  name: string;
  /** Full file text; the source for surgical edits. */
  text: string;
  /** The note's frontmatter, when it parses as owed work. */
  data: WorkData | null;
  /** Body below the frontmatter. */
  body: string;
  /**
   * Set for a note read from the old `Deeds/` folder. Absent for a note
   * from Dock or the old `Tasks/`. The app keeps the folder here only
   * to spot a reference note: a `Deeds/` note with no status is one.
   * The kind decides what a note is, never the folder.
   */
  folder?: "deeds";
  /** Why the frontmatter failed, when it did. Absent on a valid note. */
  errors?: string[];
  /**
   * Why a value was read through a fallback, one message each. The row
   * still shows, and Needs repair names it. Absent on a clean note.
   */
  warnings?: string[];
};

/** A list note, as the store exposes it: a tab name and its file. */
export type ListItem = {
  /** The note's file name without .md: the tab label. */
  name: string;
  uri: string;
};

/** A note in Lists that fails the list frontmatter, kept for repair. */
export type BrokenList = {
  /** The note's file name without .md. */
  name: string;
  uri: string;
  /** One "path: message" line per frontmatter issue. */
  errors: string[];
};

export type CaptureTarget =
  | { kind: "main" }
  | { kind: "today" }
  | { kind: "board" }
  | { kind: "list"; name: string };

export type ParsedCapture = {
  name: string;
  /** Date (YYYY-MM-DD) or datetime (YYYY-MM-DDTHH:MM), local time. */
  due?: string;
  /** Datetimes when the phone buzzes; set when the capture has a time. */
  reminders?: string[];
  /** One RRULE string, for example FREQ=MONTHLY. */
  recurrence?: string;
  /** The matched phrases, so callers can show what was consumed.
      Spans were dropped: stripping and squashing between matches
      made input indices drift, and no caller used them. */
  matches?: { kind: "date" | "recurrence"; text: string }[];
};

/** The fields the task editor can change on a note. */
export type TaskEdit = {
  name: string;
  /** The kind the editor writes: a task, a deed, a quest or an evergreen. */
  kind?: WorkKindLink | null;
  /** A deed's status. A plain task holds null, or leaves it out. */
  status?: TaskStatus | null;
  due: string | null;
  recurrence: string | null;
  /** The one list by name; null means Main. */
  list: string | null;
  reminders: string[];
  alertWeight: AlertWeight;
  body: string;
};
