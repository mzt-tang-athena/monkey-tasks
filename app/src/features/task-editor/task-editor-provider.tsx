import * as React from "react";
import { Alert, Platform } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Toast } from "@/components/ui/toast";
import { TaskEditorContext, type TaskEditorValue } from "@/hooks/use-task-editor";
import { changedFields, draftOf, isEmptyEdit } from "@/lib/task-edit";
import { tickTargetOf } from "@/lib/work-rules";
import { safeFileName } from "@/lib/vault/file-name";
import { NoteChangedError } from "@/lib/vault/notes";
import { FieldsChangedError } from "@/lib/vault/save-task-edit";
import {
  useDeleteTask,
  type DeletedTask,
} from "@/stores/tasks/mutations/use-delete-task";
import { useEditTask } from "@/stores/tasks/mutations/use-edit-task";
import { useRestoreTask } from "@/stores/tasks/mutations/use-restore-task";
import { useTickTask } from "@/stores/tasks/mutations/use-tick-task";
import { useStoreMeta, useTaskList } from "@/stores/tasks/task-state";
import { bottomBar, spacing } from "@/theme/tokens";
import type { TaskItem } from "@/types/task";
import { taskIsDone } from "@mzt-tang-athena/schemas";
import { EditorSheet } from "./components/editor-sheet";
import { useTaskDrafts } from "./hooks/use-task-drafts";
import { draftsOfUnsavedTasks, unsavedTasks, type UnsavedTask } from "./lib/unsaved-tasks";
import { useSheetClock } from "@/hooks/use-sheet-clock";
import { useStableCallback } from "@/hooks/use-stable-callback";
import {
  failureOf,
  nextDraftId,
  type Draft,
  type TaskDraftKind,
} from "@/lib/drafts/draft-file";
import { RETURN_SETTLED_MS, waitingDrafts } from "@/lib/drafts/returning";
import { lostText } from "@/lib/unsaved/lost-text";
import type { UnsavedEntry } from "@/lib/unsaved/queue";
import { useReportUnsaved } from "@/lib/unsaved/use-report-unsaved";
import { clashOf } from "./lib/clash";
import { findTask, isWorkNote } from "./lib/draft";
import {
  EMPTY_EDITOR,
  holdsMoreThanText,
  reduce,
  type EditorEvent,
  type EditorState,
  type SessionEvent,
  type WriteJob,
} from "./lib/session";

/**
 * SAF has no rename call: a rename writes the new file, copies the
 * text, and deletes the old one. Obsidian reads that as a delete plus
 * a create, so links to the old name do not follow. The first rename
 * in a session says so once; later ones stay quiet.
 */
let renameWarned = false;

const RENAME_WARNING =
  "Obsidian sees a delete and a create, so links to the old name will not follow.";

function warnRenameOnce(warn: () => void): void {
  if (!renameWarned) {
    renameWarned = true;
    warn();
  }
}

/** How long a toast with an action stays. */
const TOAST_MS = 5000;

type Notice = {
  message: string;
  action?: { label: string; accessibilityLabel: string; run: () => void };
};

/**
 * Hosts the task editor above every screen: one session per open task,
 * one write in flight at a time, delete with Undo, and the toast both
 * report through. A session outlives the sheet, so a close never
 * cancels a write.
 */
export function TaskEditorProvider({ children }: { children: React.ReactNode }) {
  const tasks = useTaskList();
  const { lists, status, stale, readError, rootUri } = useStoreMeta();
  const readWell = status === "ready" && !stale && readError == null;
  const drafts = useTaskDrafts(rootUri);
  const [lost, setLost] = React.useState<Draft<TaskDraftKind>[]>([]);
  const [kept, setKept] = React.useState<Draft<TaskDraftKind>[]>([]);
  const [deleting, setDeleting] = React.useState<string | null>(null);
  const editTask = useEditTask();
  const removeTask = useDeleteTask();
  const restoreTask = useRestoreTask();
  const tickTask = useTickTask();
  const insets = useSafeAreaInsets();

  const [state, setState] = React.useState<EditorState>(EMPTY_EDITOR);
  // The state as it stands now. A press handler belongs to an earlier
  // render, and a write settles long after it, so both read this ref and
  // write through `commit`. A job starts outside a state updater, which
  // a strict render calls twice.
  const held = React.useRef<EditorState>(EMPTY_EDITOR);
  const [notice, notify] = React.useState<Notice | null>(null);
  const [noticeAfterClose, notifyAfterClose] = React.useState<Notice | null>(null);
  // The picker the sheet opens on, for a caller that asked for one.
  const [startPicker, setStartPicker] = React.useState<"due" | null>(null);
  // The write in flight, so a delete or a tick waits for it.
  const inFlight = React.useRef<Promise<void> | null>(null);
  const openId = state.openId;
  const session = openId == null ? null : state.sessions[openId] ?? null;
  const row = openId == null ? null : (findTask(tasks, openId) ?? null);
  const shownNotice = notice ?? (session == null ? noticeAfterClose : null);
  const { mounted, progress } = useSheetClock(session != null);
  const today = new Date();

  const commit = (next: EditorState): void => {
    held.current = next;
    setState(next);
  };

  const isGone = ({ task }: UnsavedTask) => task == null && readWell && rootUri != null;
  const unsaved = unsavedTasks(state, kept, tasks).filter(
    (each) =>
      each.uri !== deleting &&
      (each.task != null || (each.neverSent == null ? status !== "loading" : isGone(each))) &&
      (rootUri == null || each.uri.startsWith(`${rootUri}/`)),
  );
  const goneIds = unsaved
    .filter(isGone)
    .map(({ id }) => id)
    .join("\n");

  React.useEffect(() => {
    if (shownNotice == null) {
      return;
    }
    const unlessShown = (each: Notice | null) => (each === shownNotice ? null : each);
    const timer = setTimeout(() => {
      notify(unlessShown);
      notifyAfterClose(unlessShown);
    }, TOAST_MS);
    return () => clearTimeout(timer);
  }, [shownNotice]);

  const attempt = React.useCallback(
    async (id: string, job: WriteJob): Promise<SessionEvent> => {
      const { edit, base, expected, taken, shown } = job;
      const target = findTask(tasks, id);
      if (target == null) {
        return { type: "failed", reason: "gone", at: nextDraftId() };
      }
      // The rename warning follows the file name the write will use,
      // not the display text: only a new file loses the old links.
      const makesNewFile =
        target.data?.title == null &&
        !taken.includes("name") &&
        `${safeFileName(edit.name)}.md` !== target.fileName;
      if (makesNewFile && Platform.OS !== "web") {
        warnRenameOnce(() =>
          Alert.alert("Rename changes the note file", RENAME_WARNING, [{ text: "OK" }]),
        );
      }
      try {
        const task = await editTask(target, edit, base, expected, taken, shown);
        if (makesNewFile && Platform.OS === "web") {
          warnRenameOnce(() => notifyAfterClose({ message: RENAME_WARNING }));
        }
        return { type: "written", edit, task, expected: drafts.landed(id, job, task) };
      } catch (error) {
        const failure = failureOf(error);
        drafts.fail(id, edit, base, failure);
        return {
          type: "failed",
          reason: error instanceof NoteChangedError ? "changed" : "failed",
          ...(error instanceof FieldsChangedError ? { found: error.found, note: error.note } : {}),
          at: failure.at,
        };
      }
    },
    [drafts, editTask, tasks],
  );

  const runWrites = React.useCallback(
    async (id: string, first: WriteJob) => {
      let job: WriteJob | null = first;
      while (job != null) {
        const event = await attempt(id, job);
        const result = reduce(held.current, { type: "session", id, event });
        commit(result.state);
        job = result.job?.job ?? null;
      }
    },
    [attempt],
  );

  const apply = React.useCallback(
    (event: EditorEvent) => {
      const result = reduce(held.current, event);
      commit(result.state);
      if (result.job != null) {
        const run = runWrites(result.job.id, result.job.job);
        inFlight.current = run;
        void run.finally(() => {
          if (inFlight.current === run) {
            inFlight.current = null;
          }
        });
      }
    },
    [runWrites],
  );

  const openTask = React.useCallback(
    (target: TaskItem, picker: "due" | null = null) => {
      notify(null);
      setStartPicker(picker);
      const kept = held.current.sessions[target.id]?.expected;
      apply({ type: "open", task: target, expected: kept ?? drafts.open(target) });
    },
    [apply, drafts],
  );

  const opener = React.useMemo<TaskEditorValue>(
    () => ({
      showing: session != null,
      open: (id, options) => {
        const target = findTask(tasks, id);
        // The editor writes work frontmatter, so a note that is not a
        // task or a deed keeps its read-only screen.
        if (target != null && isWorkNote(target)) {
          openTask(target, options?.picker);
        }
      },
    }),
    [openTask, session, tasks],
  );

  const forgetText = (id: string): void => {
    if (!holdsMoreThanText(held.current.sessions[id])) {
      apply({ type: "drop", id });
    }
  };
  const leaveTakenNames = useStableCallback(() => {
    const left = drafts.leaveTakenNames(tasks);
    left.forEach((id) => id != null && forgetText(id));
    if (left.length > 0) {
      setLost(drafts.sweep(tasks));
    }
  });
  React.useEffect(() => {
    if (readWell) {
      leaveTakenNames();
    }
  }, [leaveTakenNames, readWell, tasks]);

  const afterGoodRead = useStableCallback(() => {
    setLost(drafts.sweep(tasks));
    const uri = drafts.returned()?.fields.uri;
    const task = tasks.find((each) => each.uri === uri);
    if (task != null) {
      opener.open(task.id);
    }
  });
  const missing = lost.filter(
    ({ fields }) =>
      fields.uri !== deleting &&
      !tasks.some((task) => task.uri === fields.uri && isWorkNote(task)),
  );
  const readKept = useStableCallback(() => {
    const next = draftsOfUnsavedTasks(waitingDrafts());
    setKept((old) => (old.length === 0 && next.length === 0 ? old : next));
  });
  const finishLost = useStableCallback((draft: Draft<TaskDraftKind>): void => {
    const id = drafts.end(draft);
    readKept();
    if (id != null) {
      forgetText(id);
    }
    setLost(lost.filter((each) => each !== draft));
  });
  const discard = useStableCallback((task: UnsavedTask): void => {
    if (task.draft == null) {
      drafts.dropWhatFailed(task);
    } else {
      drafts.drop(task);
    }
    apply({ type: "drop", id: task.id });
  });
  const dismiss = useStableCallback((task: UnsavedTask): void => {
    drafts.dismiss(task);
    readKept();
  });
  React.useEffect(() => {
    if (readWell) {
      afterGoodRead();
    }
  }, [afterGoodRead, readWell, rootUri]);

  React.useEffect(() => {
    if (goneIds !== "") {
      afterGoodRead();
    }
  }, [afterGoodRead, goneIds]);

  React.useEffect(readKept, [readKept, rootUri, state.sessions]);

  const tellWhatCannotReturn = useStableCallback(() => {
    drafts.returned();
    readKept();
  });
  React.useEffect(() => {
    if (readError != null) {
      tellWhatCannotReturn();
    }
  }, [readError, tellWhatCannotReturn]);

  const dropWhatLanded = useStableCallback(() => {
    if (unsaved.length === 0) {
      return;
    }
    for (const { id, draft, task } of unsaved) {
      if (task != null && draft != null && isEmptyEdit(changedFields(draft, draftOf(task)))) {
        apply({ type: "drop", id });
      }
    }
    drafts.sweep(tasks);
    readKept();
  });
  React.useEffect(dropWhatLanded, [dropWhatLanded, openId, tasks]);

  useReportUnsaved("tasks", [
    ...missing.map((draft) =>
      lostText({
        key: `lost-${draft.id}`,
        failedAt: draft.failure?.at ?? draft.id,
        item: "task",
        text: draft.fields.text,
        onDone: () => finishLost(draft),
      }),
    ),
    ...unsaved
      .filter(({ uri }) => !missing.some(({ fields }) => fields.uri === uri))
      .map((each): UnsavedEntry => {
        const { id, name, at, neverSent, task } = each;
        const isUnsaved = neverSent == null ? "is not saved." : "has text that is not saved.";
        const end =
          neverSent == null
            ? {
                label: "Discard",
                accessibilityLabel: "discard the unsaved change",
                onPress: () => discard(each),
              }
            : {
                label: "Dismiss",
                accessibilityLabel: "dismiss the unsaved task",
                onPress: () => dismiss(each),
              };
        return {
          key: `task-${id}`,
          failedAt: at,
          message: `${name} ${isUnsaved}${isGone(each) ? " The app cannot find this task." : ""}`,
          quote: name,
          ...(neverSent == null ? {} : { reason: neverSent, tone: "info" }),
          actions:
            task == null
              ? [end]
              : [
                  {
                    label: "Open",
                    accessibilityLabel: "open the unsaved task",
                    onPress: () => opener.open(id),
                  },
                  end,
                ],
        };
      }),
  ]);

  React.useEffect(() => {
    if (openId == null) {
      return;
    }
    const timer = setTimeout(() => drafts.settle(openId), RETURN_SETTLED_MS);
    return () => clearTimeout(timer);
  }, [drafts, openId]);

  // A task can leave the list while its sheet shows, from another app or
  // the same one. The sheet then has no row to write to, so it closes.
  React.useEffect(() => {
    if (openId != null && row == null) {
      apply({ type: "close" });
      if (readWell) {
        afterGoodRead();
      }
    }
  }, [afterGoodRead, apply, openId, readWell, row]);

  /** Wait for the write in flight, then run the work that follows. */
  const settled = async (): Promise<void> => {
    const run = inFlight.current;
    if (run != null) {
      await run;
    }
  };

  const undo = async (deleted: DeletedTask): Promise<void> => {
    try {
      await restoreTask(deleted);
    } catch {
      notify({ message: "The app could not restore the task." });
    }
  };

  const remove = async (): Promise<void> => {
    if (row == null) {
      return;
    }
    const target = row;
    setDeleting(target.uri);
    apply({ type: "drop", id: target.id });
    await settled();
    try {
      const deleted = await removeTask(target);
      drafts.drop(target);
      readKept();
      notify({
        message: "Task deleted",
        action: {
          label: "Undo",
          accessibilityLabel: "undo delete",
          run: () => void undo(deleted),
        },
      });
    } catch {
      notify({ message: "The task could not be deleted." });
    } finally {
      setDeleting(null);
    }
  };

  const tick = async (): Promise<void> => {
    if (row == null) {
      return;
    }
    const target = row;
    apply({ type: "close" });
    await settled();
    if (held.current.sessions[target.id]?.write.kind === "failed") {
      openTask(target);
      return;
    }
    await tickTask(target, tickTargetOf(target));
  };

  return (
    <TaskEditorContext.Provider value={opener}>
      {children}
      {mounted && session != null && row != null ? (
        <EditorSheet
          key={openId}
          open={session != null}
          progress={progress}
          initialPicker={startPicker}
          draft={session.draft}
          unsaved={(field) => drafts.unsaved(row.id, field, session.draft)}
          onType={(field, text) => drafts.type(row, field, text, session, tasks)}
          done={row.data != null && taskIsDone(row.data)}
          today={today}
          lists={lists}
          write={session.write}
          clash={clashOf(session, today)}
          onChange={(patch) => apply({ type: "session", id: row.id, event: { type: "change", patch } })}
          onRetry={() => apply({ type: "session", id: row.id, event: { type: "retry" } })}
          onTakeTheirs={() => apply({ type: "session", id: row.id, event: { type: "takeTheirs" } })}
          onClose={() => apply({ type: "close" })}
          onDelete={() => void remove()}
          onToggle={() => void tick()}
        />
      ) : null}
      {shownNotice == null ? null : (
        <Toast
          message={shownNotice.message}
          tone="info"
          bottom={insets.bottom + bottomBar.row + spacing.s * 2}
          actions={
            shownNotice.action == null
              ? []
              : [
                  {
                    label: shownNotice.action.label,
                    accessibilityLabel: shownNotice.action.accessibilityLabel,
                    onPress: () => {
                      notify(null);
                      shownNotice.action?.run();
                    },
                  },
                ]
          }
        />
      )}
    </TaskEditorContext.Provider>
  );
}
