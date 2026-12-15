import type { Press } from "@/lib/alerts/press-file";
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
  tasksDir: string | null;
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
  /** The provisional row id of the next occurrence. */
  successorId?: string;
  /** The moment the tick counts from. */
  at: Date;
  /** The rows on screen, for the vault store's next-note look. */
  rows?: readonly TaskItem[];
};

export type Moved = { id: string; before: TaskItem; after: TaskItem };

export type Cleared = {
  removed: TaskItem[];
  kept: TaskItem[];
  /** Names the notes that stayed, for the notice banner. */
  notice?: string;
};

export type DeletedTask = {
  row: TaskItem;
  /** Opaque restore payload: the vault's exact note text. */
  text: string;
};

export type Applied = {
  before: ReadTask | null;
  after: TaskItem;
  successor?: TaskItem;
};

/**
 * The one seam every task read and write goes through. The vault store
 * keeps notes and the lane behind it. The database store keeps rows
 * and transactions behind it.
 */
export interface TaskStore {
  readonly backing: "vault" | "db";
  load(signal?: AbortSignal): Promise<TaskSnapshot>;
  tick(id: string, input: TickInput): Promise<Toggled>;
  patch(id: string, patch: WorkPatch): Promise<Written>;
  reorder(changes: { id: string; order: number }[]): Promise<Moved[]>;
  create(id: string, draft: NoteDraft): Promise<TaskItem>;
  placeOccurrence(
    id: string,
    evergreenId: string,
    due: string,
    created: string,
  ): Promise<TaskItem>;
  saveEdit(id: string, edit: TaskEdit, rev: string): Promise<Written>;
  remove(id: string): Promise<DeletedTask>;
  restore(deleted: DeletedTask): Promise<TaskItem>;
  clearCompleted(tasks: TaskItem[]): Promise<Cleared>;
  press(press: Press): Promise<Applied | null>;
}
