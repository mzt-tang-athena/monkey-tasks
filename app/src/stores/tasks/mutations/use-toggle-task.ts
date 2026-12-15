import * as React from "react";
import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import { taskIsDone } from "@monkey-tasks/schemas";
import { clearDoneFailure } from "../alert-actions";
import { useVault } from "@/lib/vault/vault-provider";
import { VAULT_SCOPE } from "@/lib/vault/read-gate";
import { nowStamp } from "@/utils/dates";
import type { TaskItem } from "@/types/task";
import { kindOf } from "@/lib/work-rules";
import { applyPatch } from "../patch";
import { cachedRows } from "../query";
import {
  insertRow,
  resolveId,
  patchRow,
  pendingId,
  removeRow,
  retireRow,
  rollbackRow,
  rowById,
  settleRow,
} from "../rows";
import { nextDue, spawnPreview, statusFor, tickedDue } from "../task-domain";
import { SuccessorKeptError, messageOf } from "../task-actions";
import {
  useVaultMutation,
  type AlarmMove,
  type VaultIo,
  type VaultMutationSpec,
} from "./use-vault-mutation";
import type { RowStep } from "./use-patch-task";

export type ToggleVariables = {
  id: string;
  to: "done" | "open";
  successorId?: string;
  at: number;
};

type ToggleContext = RowStep & { successorToken?: string };

function holds(task: TaskItem, to: ToggleVariables["to"]): boolean {
  return task.data != null && taskIsDone(task.data) === (to === "done");
}

function placeSuccessor(
  rows: TaskItem[],
  successorId: string,
  shown: string | undefined,
  note: TaskItem | undefined,
): TaskItem[] {
  if (note == null) {
    return shown == null ? rows : removeRow(rows, successorId);
  }
  const placeholder = rowById(rows, successorId);
  const survivor = rows.find((row) => row.id === note.id);
  if (survivor != null && survivor !== placeholder) {
    const next = removeRow(rows, successorId);
    retireRow(successorId, survivor.id);
    return next;
  }
  if (survivor != null) {
    return rows;
  }
  if (shown != null && placeholder != null) {
    return settleRow(rows, successorId, shown, note);
  }
  return placeholder == null ? insertRow(rows, note) : rows;
}

function newerTickWaits(
  client: QueryClient,
  rows: readonly TaskItem[],
  id: string,
): boolean {
  return client
    .getMutationCache()
    .findAll({ mutationKey: [VAULT_SCOPE, "tick"] })
    .some((mutation) => {
      if (!mutation.state.isPaused) {
        return false;
      }
      const waiting = mutation.state.variables as ToggleVariables | undefined;
      return waiting != null && resolveId(rows, waiting.id) === id;
    });
}

const spec: VaultMutationSpec<
  ToggleVariables,
  ToggledResult,
  ToggleContext | undefined
> = {
  label: "tick",
  refetchOnError: true,
  optimistic(rows, { id, to, successorId, at }) {
    const previous = rowById(rows, id);
    if (previous == null) {
      return { rows, context: undefined };
    }
    if (holds(previous, to)) {
      return { rows, context: { previous, token: previous.rev } };
    }
    const now = new Date(at);
    const updated = applyPatch(previous, {
      completed: to === "done" ? nowStamp() : null,
      status: statusFor(previous, to),
      ...(to === "done" && kindOf(previous) === "quests"
        ? { due: tickedDue(previous, now) }
        : {}),
    });
    let next = patchRow(rows, id, () => updated);
    const due = nextDue(previous, now);
    let successorToken: string | undefined;
    if (
      successorId != null &&
      due != null &&
      rowById(rows, successorId) == null
    ) {
      const successor = spawnPreview(
        previous,
        due,
        now,
        successorId,
        nowStamp(),
      );
      if (successor != null) {
        successorToken = successor.rev;
        next = insertRow(next, successor);
      }
    }
    return {
      rows: next,
      context: { previous, token: updated.rev, successorToken },
    };
  },
  async run({ id: tapped, to, successorId, at }, io) {
    const id = resolveId(io.rows(), tapped);
    if (newerTickWaits(io.client, io.rows(), id)) {
      const cached = rowById(io.rows(), id);
      if (cached != null) {
        return { before: cached, after: cached };
      }
    }
    return io.store.tick(id, {
      to,
      spawn: successorId != null,
      at: new Date(at),
    });
  },
  settle(rows, { id: tapped, successorId }, r, c, last) {
    if (c == null) {
      return rows;
    }
    const id = resolveId(rows, tapped);
    let next = settleRow(rows, id, c.token, r.after);
    if (last) {
      next = patchRow(next, r.after.id, (row) =>
        row.rev === r.after.rev ? row : r.after,
      );
    }
    if (successorId != null) {
      next = placeSuccessor(next, successorId, c.successorToken, r.successor);
    }
    return r.removed == null ? next : removeRow(next, r.removed.id);
  },
  rollback(rows, { id: tapped, successorId }, c, error) {
    if (c == null) {
      return rows;
    }
    let next = rollback(rows, resolveId(rows, tapped), c);
    if (successorId != null) {
      next = placeSuccessor(
        next,
        successorId,
        c.successorToken,
        error instanceof SuccessorKeptError ? error.successor : undefined,
      );
    }
    return next;
  },
  alarms(r): AlarmMove[] {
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
    return error instanceof SuccessorKeptError ? [[null, error.successor]] : [];
  },
};

type ToggledResult = Awaited<ReturnType<VaultIo["store"]["tick"]>>;

function rollback(rows: TaskItem[], id: string, c: ToggleContext): TaskItem[] {
  return rollbackRow(rows, id, c.token, c.previous);
}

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
      if (applied != null && to === "done") {
        clearDoneFailure(applied.after.id);
      }
    },
    [client, root, mutateAsync],
  );
}

export { messageOf };
