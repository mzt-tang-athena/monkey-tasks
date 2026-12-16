import { Platform } from "react-native";
import * as Notifications from "expo-notifications";
import * as TaskManager from "expo-task-manager";
import { performAlertPress, pressOf } from "./alert-actions";
import { openTaskStore } from "./open-store";
import { retireOldAlarmState } from "@/lib/alerts/old-alarm-state";
import { recordBreadcrumb } from "@/lib/breadcrumbs";
import { probeTaskDb } from "./db-probe";
import { probePressWrite } from "@/lib/sync/probe";
import { pushAfterPress } from "@/lib/sync/task-sync";
import {
  isButtonPayload,
  postActionFailure,
  readTaskResponse,
} from "@/lib/notifications";

/**
 * Runs a Done or Reschedule press on Android. A killed app starts a
 * host with no screen for it, and a live host already has this file
 * loaded, so the task runs in either case. The entry file imports this
 * file first, so the task is defined before Android asks for it.
 */
export const ALERT_ACTION_TASK = "monkey-tasks-alert-action";

if (Platform.OS === "android") {
  TaskManager.defineTask(ALERT_ACTION_TASK, async ({ data }) => {
    void probeTaskDb("headless");
    const response = readTaskResponse(data);
    if (response != null) {
      const press = pressOf(response);
      if (press != null) {
        recordBreadcrumb("press", "headless");
        await retireOldAlarmState().catch(() => false);
        await performAlertPress(openTaskStore(), press);
        probePressWrite();
        await pushAfterPress();
      }
      return;
    }
    if (isButtonPayload(data)) {
      await postActionFailure({
        id: "unreadable",
        title: "A button press was lost",
        body: "The reminder could not be read. Open the task to act on it.",
      }).catch(() => undefined);
    }
  });
  Notifications.registerTaskAsync(ALERT_ACTION_TASK).catch(() => undefined);
}
