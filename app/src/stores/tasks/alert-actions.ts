import { rowId } from "@monkey-tasks/schemas";
import {
  actionLabel,
  buttonAction,
  type AlertAction,
  type Press,
} from "@/lib/alerts/actions";
import {
  clearActionFailure,
  clearActionFailuresFor,
  failureId,
  recordActionFailure,
} from "@/lib/alerts/action-failures";
import { alertRingId } from "@/lib/alerts/rings";
import {
  cancelScheduled,
  clearActionFailureNotice,
  postActionFailure,
  type AlertResponse,
} from "@/lib/notifications";
import {
  acknowledgeRingNow,
  dismissRingNow,
  inTurn,
  reconcileTask,
} from "./reminder-sync";
import { messageOf } from "./message";
import type { Applied, TaskStore } from "./task-store";

/**
 * The press behind a tap on a button, or null for a tap on the
 * notification itself, on Snooze, or on a button this build lacks.
 */
export function pressOf(
  response: AlertResponse,
  now: Date = new Date(),
): Press | null {
  if (response.button == null) {
    return null;
  }
  const action = buttonAction(response.button, now);
  return action == null
    ? null
    : {
        taskId: response.taskId,
        base: response.base,
        action,
        name: response.name,
        at: now.getTime(),
      };
}

function clearSpentFailures(taskId: string, kind: AlertAction["kind"]): void {
  for (const id of clearActionFailuresFor(taskId, kind)) {
    void clearActionFailureNotice(id).catch(() => undefined);
  }
}

/**
 * The app ticked the task itself, so a Done press that failed is spent.
 * Its record and its notice go, or the app would report a failure that
 * no longer exists.
 */
export function clearDoneFailure(taskId: string): void {
  clearSpentFailures(taskId, "done");
}

/** The app dropped the task itself, so a Didn't do press that failed is spent. */
export function clearDropFailure(taskId: string): void {
  clearSpentFailures(taskId, "drop");
}

async function settleAlarms(
  store: TaskStore,
  press: Press,
  applied: Applied | null,
) {
  if (press.base != null) {
    try {
      await acknowledgeRingNow({ taskId: press.taskId, base: press.base });
    } catch {
      // The rebuild at the next start clears what this missed.
    }
  }
  if (applied == null) {
    return;
  }
  const ids = [applied.after.id];
  if (applied.successor != null) {
    ids.push(applied.successor.id);
  }
  const [after, successor] = await store.rows(ids);
  await reconcileTask(applied.before, after);
  if (successor != null) {
    await reconcileTask(null, successor);
  }
}

/**
 * A press whose write failed. The row is unchanged. A notification
 * says so, the app lists it when it opens, and the press can be tried
 * again from there.
 */
async function reportFailure(
  press: Press,
  error: unknown,
): Promise<void> {
  const id = failureId(press.taskId, press.action);
  const message = messageOf(error);
  const { name } = press;
  recordActionFailure({
    id,
    taskId: press.taskId,
    name,
    action: press.action,
    message,
    // A replay passes the press's time, so the failure keeps it too.
    at: press.at,
  });
  try {
    await postActionFailure({
      id,
      title: `${actionLabel(press.action)} did not save`,
      body: `${name}: ${message}`,
      taskId: press.taskId,
    });
  } catch {
    // The record above still shows in the app.
  }
}

type RingRef = Pick<Press, "taskId" | "base">;

function dismissPressRing(ring: RingRef): Promise<void> {
  return ring.base == null
    ? Promise.resolve()
    : dismissRingNow({ taskId: ring.taskId, base: ring.base }).catch(
        () => undefined,
      );
}

export function isOldRingId(taskId: string): boolean {
  return !rowId.safeParse(taskId).success;
}

export async function cancelOldRing(ring: RingRef): Promise<void> {
  if (ring.base != null) {
    await cancelScheduled(alertRingId(ring.taskId, ring.base)).catch(
      () => undefined,
    );
  }
  await dismissPressRing(ring);
}

/**
 * Run one press. The row write is one transaction and commits first.
 * The ring leaves the tray after it, so a kill between the two leaves
 * a ring, and pressing it again changes nothing and clears it. The
 * alarms then move in a turn queued in press order. Two presses never
 * move the alarms at once. Never throws: a failure is kept and shown.
 */
export async function performAlertPress(
  store: TaskStore,
  press: Press,
): Promise<Applied | null> {
  if (isOldRingId(press.taskId)) {
    await cancelOldRing(press);
    return null;
  }
  let applied: Applied | null;
  try {
    applied = await store.press(press);
  } catch (error) {
    await inTurn(() => reportFailure(press, error)).catch(() => undefined);
    await dismissPressRing(press);
    return null;
  }
  await dismissPressRing(press);
  const id = failureId(press.taskId, press.action);
  return inTurn(async () => {
    try {
      clearActionFailure(id);
      await clearActionFailureNotice(id).catch(() => undefined);
      await settleAlarms(store, press, applied);
    } catch (error) {
      await reportFailure(press, error).catch(() => undefined);
    }
    return applied;
  });
}
