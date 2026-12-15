import type { AlertAction } from "@/lib/alerts/actions";
import { actionLabel, buttonAction } from "@/lib/alerts/actions";
import {
  clearActionFailure,
  clearActionFailuresFor,
  failureId,
  recordActionFailure,
} from "@/lib/alerts/action-failures";
import {
  forgetPress,
  keepPress,
  markPressLanded,
  sweepPresses,
  type Press,
} from "@/lib/alerts/press-file";
import {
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
import { messageOf, SuccessorKeptError } from "./task-actions";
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
        key: response.key,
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

async function moveAlarms(applied: Applied | null, press: Press) {
  if (press.base != null) {
    // The pressed group leaves the tray and the schedule first, so a
    // moved task never keeps the ring it just answered.
    try {
      await acknowledgeRingNow({ taskId: press.taskId, base: press.base });
    } catch {
      // The rebuild below clears what this missed.
    }
  }
  if (applied == null) {
    return;
  }
  await reconcileTask(applied.before, applied.after);
  if (applied.successor != null) {
    await reconcileTask(null, applied.successor);
  }
}

/**
 * A press whose write failed. The note is unchanged. The ring left the
 * tray before the write, so a notification says so, the app lists it
 * when it opens, and the press can be tried again from there.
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
  if (error instanceof SuccessorKeptError) {
    // The next note is on disk and open, so it needs its alarm now.
    await reconcileTask(null, error.successor);
  }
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

/**
 * Run one press. The note write enters the lane at once, in press
 * order, and leaves it before the alarms move: a write never waits for
 * the alarm chain. The alarm turn is queued in the callback the lane
 * resolves into, before any native call that could yield, so the
 * presses keep their order. Two presses never move the alarms at once.
 * Never throws: a failure is kept and shown, and its file goes.
 */
function runPress(store: TaskStore, press: Press): Promise<Applied | null> {
  const id = failureId(press.taskId, press.action);
  // The lane holds both presses, so the task read they deferred runs
  // once the queue drains (ADR 20261210-how-the-app-writes-the-vault).
  return store.press(press).then(
    (applied) =>
      inTurn(async () => {
        try {
          clearActionFailure(id);
          await clearActionFailureNotice(id).catch(() => undefined);
          await moveAlarms(applied, press);
          markPressLanded(press);
        } catch (error) {
          // The note may have landed, so a retry only moves the alarms
          // again. The failure is reported and the file goes.
          await reportFailure(press, error).catch(() => undefined);
          forgetPress(press.key);
        }
        return applied;
      }),
    async (error: unknown) => {
      // Its file goes, so the same button acts again.
      await inTurn(() => reportFailure(press, error)).catch(() => undefined);
      forgetPress(press.key);
      return null;
    },
  );
}

/**
 * Its file is the press's one record, so a delivery of the same press
 * adds nothing.
 */
export async function performAlertPress(
  store: TaskStore,
  press: Press,
): Promise<Applied | null> {
  if (!keepPress(press)) {
    return null;
  }
  if (press.base != null) {
    await dismissRingNow({ taskId: press.taskId, base: press.base }).catch(
      () => undefined,
    );
  }
  return runPress(store, press);
}

/**
 * Hand every press a kill left waiting to the lane, at each JavaScript
 * start. The lane orders them and stays busy across them, so the
 * deferred task read runs once, after the last.
 */
export async function resumePresses(
  store: TaskStore,
): Promise<(Applied | null)[]> {
  const waiting = sweepPresses();
  await Promise.all(
    waiting.map((press) =>
      press.base == null
        ? undefined
        : dismissRingNow({ taskId: press.taskId, base: press.base }).catch(
            () => undefined,
          ),
    ),
  );
  return Promise.all(waiting.map((press) => runPress(store, press)));
}
