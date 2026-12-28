import { taskIsDone } from "@mzt-tang-athena/schemas";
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
import type { VaultReader, VaultWriter } from "@/lib/vault/adapter";
import { runInLane } from "@/lib/vault/lane";
import type { TaskItem } from "@/types/task";
import {
  acknowledgeRingNow,
  dismissRingNow,
  inTurn,
  reconcileTask,
  ringsAt,
} from "./reminder-sync";
import {
  completeTask,
  dropTask,
  findSuccessor,
  messageOf,
  rescheduleTask,
  SuccessorKeptError,
  type ReadTask,
} from "./task-actions";
import { taskIsDropped } from "@/lib/work-rules";
import { taskFromText } from "./task-notes";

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
        uri: response.uri,
        base: response.base,
        action,
        name: response.name,
        key: response.key,
        at: now.getTime(),
      };
}

function clearSpentFailures(uri: string, kind: AlertAction["kind"]): void {
  for (const id of clearActionFailuresFor(uri, kind)) {
    void clearActionFailureNotice(id).catch(() => undefined);
  }
}

/**
 * The app ticked the task itself, so a Done press that failed is spent.
 * Its record and its notice go, or the app would report a failure that
 * no longer exists.
 */
export function clearDoneFailure(uri: string): void {
  clearSpentFailures(uri, "done");
}

/** The app dropped the task itself, so a Didn't do press that failed is spent. */
export function clearDropFailure(uri: string): void {
  clearSpentFailures(uri, "drop");
}

/** What a press wrote, or the end state a replay found on disk. */
export type Applied = {
  before: ReadTask | null;
  after: TaskItem;
  successor?: TaskItem;
};

/**
 * Read the note a press names, as the list would: file name and all.
 * The folder listing gives the name, and the names taken beside it.
 */
async function readTask(
  adapter: VaultReader,
  uri: string,
): Promise<{ task: ReadTask; taken: Set<string> }> {
  const entries = await adapter.list(adapter.parentOf(uri));
  const entry = entries.find((candidate) => candidate.uri === uri);
  if (entry == null) {
    throw new Error("the note is gone");
  }
  const base = {
    id: uri,
    uri,
    fileName: entry.name,
    name: entry.name.replace(/\.md$/, ""),
  };
  const text = await adapter.read(uri);
  const task = taskFromText(base, text);
  if (task?.data == null) {
    throw new Error(`${entry.name} has no readable frontmatter`);
  }
  return {
    task: { ...task, data: task.data },
    taken: new Set(entries.map((candidate) => candidate.name)),
  };
}

function holdsEndState(task: ReadTask, press: Press): boolean {
  switch (press.action.kind) {
    case "reschedule":
      return task.data?.due === press.action.target;
    case "done":
      return taskIsDone(task.data);
    case "drop":
      return taskIsDropped(task.data);
  }
}

/**
 * Write what a button asks for. A note already done or dropped stays as
 * it is, so a second press makes no second next occurrence. A note that
 * no longer rings at the pressed minute stays too: a later edit moved
 * the ring, and the press must not undo it. A note that already holds
 * the end state returns its state, so the press can arm what it moved.
 */
export async function applyAlertAction(
  adapter: VaultWriter,
  press: Press,
): Promise<Applied | null> {
  const { task, taken } = await readTask(adapter, press.uri);
  if (holdsEndState(task, press)) {
    return {
      before: null,
      after: task,
      successor:
        press.action.kind === "reschedule"
          ? undefined
          : ((await findSuccessor(adapter, task, new Date(press.at))) ??
            undefined),
    };
  }
  if (taskIsDone(task.data) || taskIsDropped(task.data)) {
    return null;
  }
  if (press.base != null && !ringsAt(task, press.base)) {
    return null;
  }
  const when = new Date(press.at);
  switch (press.action.kind) {
    case "reschedule":
      return rescheduleTask(adapter, task, press.action.target);
    case "drop":
      return dropTask(adapter, task, { spawn: true, taken, at: when });
    case "done":
      return completeTask(adapter, task, { spawn: true, taken, at: when });
  }
}

async function moveAlarms(applied: Applied | null, press: Press) {
  if (press.base != null) {
    // The pressed group leaves the tray and the schedule first, so a
    // moved task never keeps the ring it just answered.
    try {
      await acknowledgeRingNow({ uri: press.uri, base: press.base });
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
  const id = failureId(press.uri, press.action);
  const message = messageOf(error);
  const { name } = press;
  recordActionFailure({
    id,
    uri: press.uri,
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
      uri: press.uri,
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
function runPress(
  adapter: VaultReader,
  press: Press,
): Promise<Applied | null> {
  const id = failureId(press.uri, press.action);
  // The lane holds both presses, so the task read they deferred runs
  // once the queue drains (ADR 20261210-how-the-app-writes-the-vault).
  const write = runInLane(
    `press ${press.action.kind}`,
    adapter,
    (vault) => applyAlertAction(vault, press),
    { defersTaskRead: true },
  );
  return write.then(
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
  adapter: VaultReader,
  press: Press,
): Promise<Applied | null> {
  if (!keepPress(press)) {
    return null;
  }
  if (press.base != null) {
    await dismissRingNow({ uri: press.uri, base: press.base }).catch(
      () => undefined,
    );
  }
  return runPress(adapter, press);
}

/**
 * Hand every press a kill left waiting to the lane, at each JavaScript
 * start. The lane orders them and stays busy across them, so the
 * deferred task read runs once, after the last.
 */
export async function resumePresses(
  adapter: VaultReader,
): Promise<(Applied | null)[]> {
  const waiting = sweepPresses();
  await Promise.all(
    waiting.map((press) =>
      press.base == null
        ? undefined
        : dismissRingNow({ uri: press.uri, base: press.base }).catch(
            () => undefined,
          ),
    ),
  );
  return Promise.all(waiting.map((press) => runPress(adapter, press)));
}
