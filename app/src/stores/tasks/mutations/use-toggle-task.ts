import * as React from "react";
import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import { taskIsDone } from "@mzt-tang-athena/schemas";
import { clearDoneFailure } from "../alert-actions";
import { useVault } from "@/lib/vault/vault-provider";
import { VAULT_SCOPE } from "@/lib/vault/read-gate";
import { nowStamp } from "@/utils/dates";
import type { TaskItem } from "@/types/task";
import { applyPatch } from "../patch";
import { cachedRows } from "../query";
import {
  PENDING,
  insertRow,
  liveRowId,
  patchRow,
  pendingId,
  removeRow,
  retireRow,
  rollbackRow,
  rowById,
  settleRow,
} from "../rows";
import { isUntouchedSpawn, spawnContent, spawnFileName } from "../spawn";
import {
  SuccessorKeptError,
  completeTask,
  messageOf,
  nextDue,
  patchTaskNote,
  spawnInput,
  statusFor,
  tickedDue,
} from "../task-actions";
import { kindOf } from "@/lib/work-rules";
import { taskFromText } from "../task-notes";
import {
  readRow,
  requireRow,
  useVaultMutation,
  type AlarmMove,
  type VaultIo,
  type VaultMutationSpec,
} from "./use-vault-mutation";
import type { RowStep } from "./use-patch-task";

export type ToggleVariables = {
  id: string;
  /**
   * The opposite of what the row showed when it was tapped. A toggle
   * whose note already holds this state changes nothing.
   */
  to: "done" | "open";
  /**
   * The provisional id of the next occurrence, set when a recurring
   * task goes to done and its rule has a next date (ADR 0027).
   */
  successorId?: string;
  /** The tap's time, so a retry names the same next note. */
  at: number;
};

type ToggleContext = RowStep & { successorText?: string };

type Toggled = {
  before: TaskItem;
  after: TaskItem;
  /** The next occurrence a tick made. */
  successor?: TaskItem;
  /** The next occurrence an untick took back. */
  removed?: TaskItem;
  /** Shown in the failure list, though the write landed. */
  notice?: string;
};

/**
 * Whether the task is already in the state a toggle asks for. A retry
 * runs the variables of an old tap, and a later tap can have landed
 * that state since.
 */
function holds(task: TaskItem, to: ToggleVariables["to"]): boolean {
  return task.data != null && taskIsDone(task.data) === (to === "done");
}

/**
 * Make the next occurrence's row agree with its note. `shown` is the
 * text of the row the tap put up, when it put one up. `note` is the
 * note the tick made or kept, or undefined when no note exists.
 *
 * The note can already have a row, from a read before this tap. That
 * row's id wins, and the pending row goes: a tap queued on the pending
 * row lands on the survivor. A row with no note goes, whatever happened
 * to it since; a row this tap did not put up belongs to a note, so it
 * stays.
 */
function placeSuccessor(
  rows: TaskItem[],
  successorId: string,
  shown: string | undefined,
  note: TaskItem | undefined,
): TaskItem[] {
  if (note == null) {
    return shown == null ? rows : removeRow(rows, successorId);
  }
  const survivor = rows.find(
    (row) => row.uri === note.uri && row.id !== successorId,
  );
  if (survivor != null) {
    retireRow(successorId, survivor.id);
    return removeRow(rows, successorId);
  }
  if (shown != null) {
    return settleRow(rows, successorId, shown, note);
  }
  return rowById(rows, successorId) == null ? insertRow(rows, note) : rows;
}

/**
 * Whether a newer tick of this row waits in the vault queue. TanStack
 * runs one scoped vault mutation at a time, so a tick is paused only
 * while it waits its turn, and every paused tick sits behind the one
 * asking. Order needs no other check.
 */
function newerTickWaits(client: QueryClient, id: string): boolean {
  return client
    .getMutationCache()
    .findAll({ mutationKey: [VAULT_SCOPE, "tick"] })
    .some((mutation) => {
      if (!mutation.state.isPaused) {
        return false;
      }
      const waiting = mutation.state.variables as ToggleVariables | undefined;
      return waiting != null && liveRowId(waiting.id) === id;
    });
}

const spec: VaultMutationSpec<ToggleVariables, Toggled, ToggleContext | undefined> = {
  label: "tick",
  refetchOnError: true,
  optimistic(rows, { id, to, successorId, at }) {
    const previous = rowById(rows, id);
    if (previous == null) {
      return { rows, context: undefined };
    }
    if (holds(previous, to)) {
      return { rows, context: { previous, text: previous.text } };
    }
    const now = new Date(at);
    const updated = applyPatch(previous, {
      completed: to === "done" ? nowStamp() : null,
      status: statusFor(previous, to),
      // A quest tick writes the day it was ticked, before its next note.
      // An evergreen is optional too, but it has no due to move.
      ...(to === "done" && kindOf(previous) === "quests"
        ? { due: tickedDue(previous, now) }
        : {}),
    });
    let next = patchRow(rows, id, () => updated);
    const due = nextDue(previous, now);
    let successorText: string | undefined;
    // A retry can find the row of the next note its first try kept. It
    // puts up no second row with the same id.
    if (
      successorId != null &&
      due != null &&
      rowById(rows, successorId) == null
    ) {
      const input = spawnInput(previous, due, now);
      const taken = new Set(rows.map((row) => row.fileName));
      const successor = taskFromText(
        {
          id: successorId,
          uri: successorId,
          fileName: spawnFileName(input.title, due, taken),
          name: input.title,
        },
        spawnContent(input, nowStamp()),
      );
      if (successor == null) {
        return { rows: next, context: { previous, text: updated.text } };
      }
      successorText = successor.text;
      next = insertRow(next, successor);
    }
    return { rows: next, context: { previous, text: updated.text, successorText } };
  },
  async run({ id: tapped, to, successorId, at }, io) {
    const id = liveRowId(tapped);
    if (newerTickWaits(io.client, id)) {
      // A newer tap of this row carries the rows and the note. This one
      // writes nothing and settles as it stands: no read, no write.
      const cached = rowById(io.rows(), id);
      if (cached != null) {
        return { before: cached, after: cached };
      }
    }
    const before = await readRow(io.adapter, requireRow(io.rows(), id));
    if (holds(before, to)) {
      // A later tap landed this state. A second tick would make a
      // second next occurrence, so the write does nothing.
      return { before, after: before };
    }
    const now = new Date(at);
    if (to === "open") {
      return reopen(before, io, now);
    }
    return completeTask(io.adapter, before, {
      spawn: successorId != null,
      successorId,
      taken: new Set(
        io
          .rows()
          .filter((row) => row.id !== successorId)
          .map((row) => row.fileName),
      ),
      at: now,
    });
  },
  settle(rows, { id: tapped, successorId }, r, c, last) {
    if (c == null) {
      return rows;
    }
    const id = liveRowId(tapped);
    let next = settleRow(rows, id, c.text, r.after);
    if (last) {
      // A Retry can run while another tap on the row is pending. That
      // tap fails and rolls the row back, so the row no longer holds
      // this write's text. With no write left, the note is the truth.
      next = patchRow(next, id, (row) =>
        row.text === r.after.text
          ? row
          : { ...r.after, id, uri: row.uri, fileName: row.fileName },
      );
    }
    if (successorId != null) {
      next = placeSuccessor(next, successorId, c.successorText, r.successor);
    }
    return r.removed == null ? next : removeRow(next, r.removed.id);
  },
  rollback(rows, { id: tapped, successorId }, c, error) {
    if (c == null) {
      return rows;
    }
    let next = rollbackRow(rows, liveRowId(tapped), c.text, c.previous);
    if (successorId != null) {
      // Only a SuccessorKeptError leaves a next note that this try made.
      next = placeSuccessor(
        next,
        successorId,
        c.successorText,
        error instanceof SuccessorKeptError ? error.successor : undefined,
      );
    }
    return next;
  },
  alarms(r): AlarmMove[] {
    // A toggle that found its state already on disk moved no alarm.
    const moves: AlarmMove[] =
      r.after === r.before ? [] : [[r.before, r.after]];
    if (r.successor != null) {
      moves.push([null, r.successor]);
    }
    if (r.removed != null) {
      moves.push([r.removed, null]);
    }
    return moves;
  },
  errorAlarms(error): AlarmMove[] {
    // The kept note is on disk and open, so it needs its alarm now, not
    // after the next read.
    return error instanceof SuccessorKeptError
      ? [[null, error.successor]]
      : [];
  },
};

/**
 * Reopen an occurrence. Its successor goes too, but only while it still
 * holds the text the tick wrote. An edited or completed one stays,
 * because deleting it would drop the user's work.
 */
async function reopen(
  before: TaskItem,
  io: VaultIo,
  at: Date,
): Promise<Toggled> {
  const written = await patchTaskNote(io.adapter, before, {
    completed: null,
    status: statusFor(before, "open"),
  });
  const after = written.after;
  const due = nextDue(before, at);
  if (due == null) {
    return { before, after };
  }
  const link = `[[${before.fileName.replace(/\.md$/, "")}]]`;
  const spawn = io
    .rows()
    .find(
      (row) =>
        row.data?.["recurrence previous"] === link &&
        !row.uri.startsWith(PENDING),
    );
  if (spawn == null) {
    return { before, after };
  }
  try {
    const fresh = taskFromText(spawn, await io.adapter.read(spawn.uri));
    if (fresh == null || !isUntouchedSpawn(fresh, spawnInput(before, due, at))) {
      return {
        before,
        after,
        notice: "the next occurrence was edited, so both notes stay",
      };
    }
    await io.adapter.remove(spawn.uri);
    return { before, after, removed: spawn };
  } catch (error) {
    return {
      before,
      after,
      notice: `the next occurrence could not be taken back: ${messageOf(error)}`,
    };
  }
}

/**
 * Tick or untick a task. The direction comes from the row in the cache
 * now, so a second tap in the same frame undoes the first. A recurring
 * tick shows the next occurrence at once. The promise settles when the
 * write does and never rejects: a failure goes to the failure list.
 */
export function useToggleTask(): (task: TaskItem) => Promise<void> {
  const client = useQueryClient();
  const { root } = useVault();
  const { mutateAsync } = useVaultMutation(spec);
  return React.useCallback(
    async (task) => {
      const current = rowById(cachedRows(client, root), task.id) ?? task;
      const to =
        current.data != null && taskIsDone(current.data) ? "open" : "done";
      const successorId =
        to === "done" && nextDue(current) != null ? pendingId() : undefined;
      const applied = await mutateAsync({
        id: current.id,
        to,
        successorId,
        at: Date.now(),
      }).catch(() => undefined);
      // A Done press that failed, then a tick in the list: the failure
      // it reported is now done, so its record and notice go.
      if (applied != null && to === "done") {
        clearDoneFailure(current.uri);
      }
    },
    [client, root, mutateAsync],
  );
}
