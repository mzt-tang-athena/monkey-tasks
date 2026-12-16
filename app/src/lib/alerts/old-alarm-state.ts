import type { Db } from "@monkey-tasks/schemas";
import { clearAcked } from "./acked";
import { clearAllActionFailures } from "./action-failures";
import { clearJson } from "./json-store";
import { cancelAllScheduled, dismissAllDelivered } from "@/lib/notifications";

/**
 * Before the database, an alarm named its task by the note's uri. A
 * press, an ack and a failure did the same. None of those ids can name
 * a row, so the first launch on the database drops them all, then the
 * caller plans every alarm again from the rows. ADR
 * `20261214-tasks-live-in-sqlite` records the cost: one launch where a
 * ring may arrive late.
 */
export const OLD_ALARM_STATE_KEY = "alarm-ids-on-rows";

const PRESS_FILE = "monkey-tasks-handled-actions.json";
const PRESS_WEB_KEY = "monkey-tasks.handled-actions";

export function oldAlarmStateRetired(db: Db): boolean {
  return (
    db.get<{ v: string }>("SELECT v FROM meta WHERE k=?", OLD_ALARM_STATE_KEY) !=
    null
  );
}

let inFlight: Promise<boolean> | null = null;

/**
 * Cancel every scheduled ring, clear the tray, and delete the old press,
 * ack and failure records. It marks the work done last, so a kill in the
 * middle runs it again on the next launch. Every step is safe to repeat.
 * Callers that overlap share one run, so a late copy never cancels the
 * rings a rebuild just planned. A failed run frees the next call to retry.
 */
export function retireOldAlarmState(): Promise<boolean> {
  inFlight ??= retire().finally(() => {
    inFlight = null;
  });
  return inFlight;
}

async function retire(): Promise<boolean> {
  const { openTaskDb } = await import("@/lib/task-db/open");
  const db = openTaskDb();
  if (oldAlarmStateRetired(db)) {
    return false;
  }
  await cancelAllScheduled();
  await dismissAllDelivered();
  const cleared = [
    clearAcked(),
    clearAllActionFailures(),
    clearJson(PRESS_FILE, PRESS_WEB_KEY),
  ];
  if (cleared.includes(false)) {
    throw new Error("old alarm records could not be cleared");
  }
  db.run(
    "INSERT INTO meta(k,v) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v",
    OLD_ALARM_STATE_KEY,
    "1",
  );
  return true;
}
