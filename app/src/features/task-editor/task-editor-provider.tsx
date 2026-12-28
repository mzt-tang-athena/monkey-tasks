import * as React from "react";
import { Alert, Platform } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { LostText } from "@/components/ui/lost-text";
import { Toast } from "@/components/ui/toast";
import { TaskEditorContext, type TaskEditorValue } from "@/hooks/use-task-editor";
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
import { useSheetClock } from "@/hooks/use-sheet-clock";
import { useStableCallback } from "@/hooks/use-stable-callback";
import type { Draft, TaskDraftKind } from "@/lib/drafts/draft-file";
import { RETURN_SETTLED_MS } from "@/lib/drafts/returning";
import { clashOf } from "./lib/clash";
import { findTask, isWorkNote } from "./lib/draft";
import {
  EMPTY_EDITOR,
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

/** React Native Web's Alert is a no-op, so the web gets the browser's. */
function warnRename(): void {
  const message =
    "Obsidian sees a delete and a create, so links to the old name will not follow.";
  if (Platform.OS === "web") {
    globalThis.alert(message);
    return;
  }
  Alert.alert("Rename changes the note file", message, [{ text: "OK" }]);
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
  const [notice, setNotice] = React.useState<Notice | null>(null);
  // The picker the sheet opens on, for a caller that asked for one.
  const [startPicker, setStartPicker] = React.useState<"due" | null>(null);
  // The write in flight, so a delete or a tick waits for it.
  const inFlight = React.useRef<Promise<void> | null>(null);
  const openId = state.openId;
  const session = openId == null ? null : state.sessions[openId] ?? null;
  const row = openId == null ? null : (findTask(tasks, openId) ?? null);
  const { mounted, progress } = useSheetClock(session != null);
  const today = new Date();

  const commit = (next: EditorState): void => {
    held.current = next;
    setState(next);
  };

  const notify = React.useCallback((next: Notice) => {
    setNotice(next);
  }, []);

  React.useEffect(() => {
    if (notice == null) {
      return;
    }
    const timer = setTimeout(() => setNotice(null), TOAST_MS);
    return () => clearTimeout(timer);
  }, [notice]);

  const attempt = React.useCallback(
    async (id: string, job: WriteJob): Promise<SessionEvent> => {
      const { edit, base, expected, taken, shown } = job;
      const target = findTask(tasks, id);
      if (target == null) {
        return { type: "failed", reason: "gone" };
      }
      // The rename warning follows the file name the write will use,
      // not the display text: only a new file loses the old links.
      if (
        target.data?.title == null &&
        !taken.includes("name") &&
        `${safeFileName(edit.name)}.md` !== target.fileName &&
        !renameWarned
      ) {
        renameWarned = true;
        warnRename();
      }
      try {
        const task = await editTask(target, edit, base, expected, taken, shown);
        return { type: "written", edit, task, expected: drafts.landed(id, job, task) };
      } catch (error) {
        return {
          type: "failed",
          reason: error instanceof NoteChangedError ? "changed" : "failed",
          ...(error instanceof FieldsChangedError ? { found: error.found, note: error.note } : {}),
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
      setNotice(null);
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

  const afterGoodRead = useStableCallback(() => {
    setLost(drafts.sweep(tasks));
    const uri = drafts.returned()?.fields.uri;
    const task = tasks.find((each) => each.uri === uri);
    if (task != null) {
      opener.open(task.id);
    }
  });
  const missing = lost.find(
    ({ fields }) => !tasks.some((task) => task.uri === fields.uri && isWorkNote(task)),
  );
  const finishLost = (draft: Draft<TaskDraftKind>): void => {
    const id = drafts.end(draft);
    if (id != null) {
      apply({ type: "drop", id });
    }
    setLost(lost.filter((each) => each !== draft));
  };
  React.useEffect(() => {
    if (readWell) {
      afterGoodRead();
    }
  }, [afterGoodRead, readWell, rootUri]);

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
    apply({ type: "drop", id: target.id });
    await settled();
    try {
      const deleted = await removeTask(target);
      drafts.drop(target);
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
          onType={(field, text) => drafts.type(row, field, text, session)}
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
      {notice == null && missing != null ? (
        <LostText
          item="task"
          text={missing.fields.text}
          onDone={() => finishLost(missing)}
        />
      ) : null}
      {notice == null ? null : (
        <Toast
          message={notice.message}
          tone="info"
          bottom={insets.bottom + bottomBar.row + spacing.s * 2}
          actions={
            notice.action == null
              ? []
              : [
                  {
                    label: notice.action.label,
                    accessibilityLabel: notice.action.accessibilityLabel,
                    onPress: () => {
                      setNotice(null);
                      notice.action?.run();
                    },
                  },
                ]
          }
        />
      )}
    </TaskEditorContext.Provider>
  );
}
