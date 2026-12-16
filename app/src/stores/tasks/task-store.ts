import type { Press } from "@/lib/alerts/actions";
import type {
  BrokenList,
  ListItem,
  TaskEdit,
  TaskItem,
  WorkData,
  WorkPatch,
} from "@/types/task";
import type { NoteDraft } from "./capture-draft";

/** A task whose frontmatter read. */
export type ReadTask = TaskItem & { data: WorkData };

export type TaskSnapshot = {
  tasks: TaskItem[];
  lists: ListItem[];
  broken: BrokenList[];
};

export type Written = { before: TaskItem; after: TaskItem };

export type Toggled = {
  before: TaskItem;
  after: TaskItem;
  /** The next occurrence a tick made. */
  successor?: TaskItem;
  /** The next occurrence an untick took back. */
  removed?: TaskItem;
  /** Shown in the failure list, though the write landed. */
  notice?: string;
};

export type TickInput = {
  to: "done" | "open";
  /** Make the next occurrence of a recurring task. */
  spawn: boolean;
  /** The moment the tick counts from. */
  at: Date;
};

export type Moved = { id: string; before: TaskItem; after: TaskItem };

export type Cleared = {
  removed: TaskItem[];
  kept: TaskItem[];
  /** Names the notes that stayed, for the notice banner. */
  notice?: string;
};

/** What `remove` hands back: the row, and what only the store can restore from. */
export type DeletedTask = {
  row: TaskItem;
  /** Opaque to every caller. `restore` reads it back. */
  snapshot: unknown;
};

export type Applied = {
  before: ReadTask | null;
  after: TaskItem;
  successor?: TaskItem;
};

/**
 * The one seam every task read and write goes through. The store keeps
 * rows and transactions behind it.
 */
export interface TaskStore {
  readonly backing: "db";
  load(signal?: AbortSignal): Promise<TaskSnapshot>;
  /** The rows now, when the database opens without waiting. Else null. */
  peek(): TaskSnapshot | null;
  tick(id: string, input: TickInput): Promise<Toggled>;
  patch(id: string, patch: WorkPatch): Promise<Written>;
  reorder(changes: { id: string; order: number }[]): Promise<Moved[]>;
  /** The store names the row. The result is the landed row, id and all. */
  create(draft: NoteDraft): Promise<TaskItem>;
  placeOccurrence(
    evergreenId: string,
    due: string,
    created: string,
  ): Promise<TaskItem>;
  saveEdit(id: string, edit: TaskEdit, rev: string): Promise<Written>;
  remove(id: string): Promise<DeletedTask>;
  restore(deleted: DeletedTask): Promise<TaskItem>;
  clearCompleted(tasks: TaskItem[]): Promise<Cleared>;
  press(press: Press): Promise<Applied | null>;
  rows(ids: string[]): Promise<(TaskItem | null)[]>;
}
