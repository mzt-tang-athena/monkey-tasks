import {
  changedFields,
  draftOf,
  isEmptyEdit,
  pickFields,
  type SeenTask,
} from "@/lib/task-edit";
import type { TaskEdit, TaskItem } from "@/types/task";

/**
 * Why a write failed, as the sheet explains it: the note changed on
 * disk since the editor read it, the task left the vault, or the write
 * itself failed.
 */
export type WriteFailure = "changed" | "gone" | "failed";

/** Where the one write of a task stands. */
export type WriteState =
  | { kind: "idle" }
  | { kind: "writing" }
  | { kind: "failed"; reason: WriteFailure; found: Partial<SeenTask> };

export type WriteJob = {
  edit: TaskEdit;
  base: TaskItem;
  expected: Partial<SeenTask>;
};

export type Session = {
  draft: TaskEdit;
  base: TaskItem;
  expected: Partial<SeenTask>;
  write: WriteState;
  queued: boolean;
};

export type SessionEvent =
  | { type: "change"; patch: Partial<TaskEdit> }
  | { type: "written"; edit: TaskEdit; task: TaskItem; expected: Partial<SeenTask> }
  | { type: "failed"; reason: WriteFailure; found?: Partial<SeenTask> }
  | { type: "retry" };

function writing(session: Session): { session: Session; job: WriteJob } {
  const { draft: edit, base, expected } = session;
  return {
    session: { ...session, write: { kind: "writing" }, queued: false },
    job: { edit, base, expected },
  };
}

/**
 * The write queue of one task, as a pure step. A change starts a write
 * unless one runs; then it waits, and only the latest draft goes next.
 * A failure keeps the draft on screen and starts nothing.
 */
export function step(
  session: Session,
  event: SessionEvent,
): { session: Session; job: WriteJob | null } {
  switch (event.type) {
    case "change": {
      const draft = { ...session.draft, ...event.patch };
      if (isEmptyEdit(changedFields(draft, session.draft))) {
        return { session, job: null };
      }
      const next = { ...session, draft };
      if (session.write.kind === "writing") {
        return { session: { ...next, queued: true }, job: null };
      }
      return writing(next);
    }
    case "written": {
      const opened = draftOf(session.base);
      const saved = changedFields(event.edit, opened);
      const newer = changedFields(session.draft, event.edit);
      const started = pickFields(
        { ...opened, ...session.expected },
        (field) => field in newer && !(field in saved),
      );
      const next = {
        ...session,
        draft: { ...draftOf(event.task), ...newer },
        base: event.task,
        expected: { ...started, ...event.expected },
      };
      if (session.queued && !isEmptyEdit(newer)) {
        return writing(next);
      }
      return {
        session: { ...next, write: { kind: "idle" }, queued: false },
        job: null,
      };
    }
    case "failed":
      return {
        session: {
          ...session,
          write: { kind: "failed", reason: event.reason, found: event.found ?? {} },
          queued: false,
        },
        job: null,
      };
    case "retry":
      if (session.write.kind !== "failed") {
        return { session, job: null };
      }
      return writing({
        ...session,
        expected: { ...session.expected, ...session.write.found },
      });
  }
}

/**
 * Every task the editor holds. Only one shows. A closed task keeps its
 * session while its write runs or after it failed, so closing the sheet
 * never drops a write.
 */
export type EditorState = {
  openId: string | null;
  sessions: Readonly<Record<string, Session>>;
};

export type EditorEvent =
  | { type: "open"; task: TaskItem; expected: Partial<SeenTask> }
  | { type: "close" }
  /** Forget a task: it was deleted, ticked, or its failure dismissed. */
  | { type: "drop"; id: string }
  | { type: "session"; id: string; event: SessionEvent };

export const EMPTY_EDITOR: EditorState = { openId: null, sessions: {} };

export function unsavedIds({ openId, sessions }: EditorState): string[] {
  return Object.keys(sessions).filter(
    (id) => id !== openId && sessions[id].write.kind === "failed",
  );
}

/** A session the sheet no longer shows and that holds nothing unsaved. */
function settled(state: EditorState, id: string): boolean {
  const session = state.sessions[id];
  return (
    session != null &&
    id !== state.openId &&
    session.write.kind === "idle" &&
    !session.queued
  );
}

function without(state: EditorState, id: string): EditorState {
  const { [id]: _gone, ...rest } = state.sessions;
  return { ...state, sessions: rest };
}

export function reduce(
  state: EditorState,
  event: EditorEvent,
): { state: EditorState; job: { id: string; job: WriteJob } | null } {
  switch (event.type) {
    case "open": {
      // A task reopened while its write runs or after it failed shows
      // the draft it left with.
      const { task, expected } = event;
      const session: Session = state.sessions[task.id] ?? {
        draft: draftOf(task),
        base: task,
        expected,
        write: { kind: "idle" },
        queued: false,
      };
      let next: EditorState = {
        openId: task.id,
        sessions: { ...state.sessions, [task.id]: session },
      };
      if (state.openId != null && settled(next, state.openId)) {
        next = without(next, state.openId);
      }
      return { state: next, job: null };
    }
    case "close": {
      if (state.openId == null) {
        return { state, job: null };
      }
      const closed = state.openId;
      const next = { ...state, openId: null };
      return {
        state: settled(next, closed) ? without(next, closed) : next,
        job: null,
      };
    }
    case "drop": {
      const next = without(state, event.id);
      return {
        state: state.openId === event.id ? { ...next, openId: null } : next,
        job: null,
      };
    }
    case "session": {
      const session = state.sessions[event.id];
      if (session == null) {
        return { state, job: null };
      }
      const result = step(session, event.event);
      const next: EditorState = {
        ...state,
        sessions: { ...state.sessions, [event.id]: result.session },
      };
      return {
        state: settled(next, event.id) ? without(next, event.id) : next,
        job: result.job == null ? null : { id: event.id, job: result.job },
      };
    }
  }
}
