import {
  changedFields,
  draftOf,
  fieldsOf,
  isEmptyEdit,
  keptEdit,
  overReferenceText,
  pickFields,
  seenIn,
  type EditField,
  type SeenTask,
} from "@/lib/task-edit";
import { keepReferenceText } from "@/lib/references/links";
import { taskAfter, type Shown } from "@/lib/vault/save-task-edit";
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
  | {
      kind: "failed";
      reason: WriteFailure;
      found: Partial<SeenTask>;
      note?: TaskItem;
      at: number;
    };

export type WriteJob = {
  edit: TaskEdit;
  base: TaskItem;
  expected: Partial<SeenTask>;
  taken: readonly EditField[];
  shown?: Shown;
};

type Answer = Shown & { values: Partial<SeenTask> };

export type Session = {
  draft: TaskEdit;
  base: TaskItem;
  expected: Partial<SeenTask>;
  taken: readonly EditField[];
  answer?: Answer;
  write: WriteState;
  queued: boolean;
};

export type SessionEvent =
  | { type: "change"; patch: Partial<TaskEdit> }
  | { type: "written"; edit: TaskEdit; task: TaskItem; expected: Partial<SeenTask> }
  | {
      type: "failed";
      reason: WriteFailure;
      found?: Partial<SeenTask>;
      note?: TaskItem;
      at: number;
    }
  | { type: "retry" }
  | { type: "takeTheirs" };

function writing(session: Session): { session: Session; job: WriteJob } {
  const { draft: edit, base, taken, answer } = session;
  return {
    session: { ...session, write: { kind: "writing" }, queued: false },
    job: { edit, base, expected: allExpected(session), taken, shown: answer },
  };
}

function allExpected({ expected, answer }: Session): Partial<SeenTask> {
  return { ...expected, ...answer?.values };
}

function withoutOldAnswers(session: Session): Session {
  const isAsking = session.write.kind === "failed" && session.write.note != null;
  return isAsking ? { ...session, taken: [], answer: undefined } : session;
}

function typedIn({ draft, base }: Session): Partial<SeenTask> {
  return changedFields(draft, draftOf(base));
}

export function holdsMoreThanText(session: Session | undefined): boolean {
  const typed = session == null ? [] : fieldsOf(typedIn(session));
  return typed.some((field) => field !== "name" && field !== "body");
}

function fieldsGivenUp(
  session: Session,
  { found, note = session.base }: { found: Partial<SeenTask>; note?: TaskItem },
): Record<"mine" | "theirs", readonly EditField[]> {
  const { draft, base, taken } = session;
  const typed = typedIn(session);
  const answered = taken.filter((field) => !(field in found));
  const claimed = fieldsOf(typed).filter((field) => !answered.includes(field));
  const kept = changedFields(keptEdit(draft, base, draftOf(note), answered), draftOf(base));
  const isOver = "end" in found && claimed.length === 0;
  return {
    mine: isOver || claimed.some((field) => !(field in kept)) ? [] : answered,
    theirs: [...new Set([...taken, ...fieldsOf("end" in found ? { ...typed, ...found } : found)])],
  };
}

type Choice = { mine: SeenTask; theirs: SeenTask; refused: EditField[] };

export function choiceIn(session: Session, { found, note }: Shown): Choice {
  const { draft: edit, base } = session;
  const typed = changedFields(overReferenceText(edit, base, draftOf(note)), draftOf(base));
  const givenUp = fieldsGivenUp(session, { found, note });
  const mine = taskAfter(note, { edit, base, taken: givenUp.mine });
  const theirs = taskAfter(note, { edit, base, taken: givenUp.theirs });
  const written = changedFields(mine, seenIn(note));
  const lost = changedFields(typed, mine);
  const isPicked = (field: EditField) =>
    lost[field] != null || (field === "due" && edit.kind !== "[[series]]");
  const refused = fieldsOf(lost).filter(
    (field) => isPicked(field) && !(field in written) && !givenUp.mine.includes(field),
  );
  return { mine, theirs, refused };
}

function needsAnAnswer({ mine, theirs, refused }: Choice): boolean {
  return refused.length > 0 || !isEmptyEdit(changedFields(mine, theirs));
}

function stillClashes(session: Session): boolean {
  if (session.write.kind !== "failed" || isEmptyEdit(session.write.found)) {
    return false;
  }
  const { found } = session.write;
  const typed = typedIn(session);
  const differs = changedFields(found, session.draft);
  return (
    !isEmptyEdit(typed) &&
    fieldsOf(found).every((field) => field in typed && field in differs)
  );
}

/**
 * The write queue of one task, as a pure step. A change starts a write
 * unless one runs; then it waits, and only the latest draft goes next.
 */
export function step(
  session: Session,
  event: SessionEvent,
): { session: Session; job: WriteJob | null } {
  switch (event.type) {
    case "change": {
      const draft = { ...session.draft, ...event.patch };
      const changed = changedFields(draft, session.draft);
      if (isEmptyEdit(changed)) {
        return { session, job: null };
      }
      const taken = session.taken.filter((field) => !(field in changed));
      const next = { ...session, draft, taken };
      if (session.write.kind === "writing") {
        return { session: { ...next, queued: true }, job: null };
      }
      return stillClashes(next) ? { session: next, job: null } : writing(withoutOldAnswers(next));
    }
    case "written": {
      const opened = draftOf(session.base);
      const saved = changedFields(event.edit, opened);
      const typed = changedFields(session.draft, event.edit);
      const newer =
        typed.body === undefined
          ? typed
          : { ...typed, body: keepReferenceText(typed.body, event.edit.body, event.task.body) };
      const started = pickFields(
        { ...opened, ...allExpected(session) },
        (field) => field in newer && !(field in saved),
      );
      const next = {
        ...session,
        draft: { ...draftOf(event.task), ...newer },
        base: event.task,
        expected: { ...started, ...event.expected },
        taken: [],
        answer: undefined,
      };
      if (session.queued && !isEmptyEdit(newer)) {
        return writing(next);
      }
      return {
        session: { ...next, write: { kind: "idle" }, queued: false },
        job: null,
      };
    }
    case "failed": {
      const { reason, found = {}, note, at } = event;
      const next: Session = {
        ...session,
        write: { kind: "failed", reason, found, note, at },
        queued: false,
      };
      return note == null || needsAnAnswer(choiceIn(next, { found, note }))
        ? { session: next, job: null }
        : step(next, { type: "takeTheirs" });
    }
    case "retry":
    case "takeTheirs": {
      if (session.write.kind !== "failed") {
        return { session, job: null };
      }
      const { found, note } = session.write;
      const taken = fieldsGivenUp(session, session.write)[event.type === "retry" ? "mine" : "theirs"];
      const seen = note == null ? {} : pickFields(seenIn(note), (field) => (taken as string[]).includes(field));
      const values = { ...session.answer?.values, ...seen, ...found };
      return writing({
        ...session,
        taken,
        answer: note == null ? session.answer : { note, found, values },
      });
    }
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
        taken: [],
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
