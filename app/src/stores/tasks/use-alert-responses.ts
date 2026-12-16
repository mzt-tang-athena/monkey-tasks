import { useEffect } from "react";
import type { QueryClient } from "@tanstack/react-query";
import { openLists, openTask } from "@/lib/task-route";
import {
  addAlertResponseListener,
  takeAlertResponse,
  type AlertResponse,
} from "@/lib/notifications";
import { acknowledgeRing } from "@/stores/tasks/reminder-sync";
import { SNOOZE_BUTTON } from "@/lib/alerts/actions";
import { requestSnooze } from "@/lib/alerts/snooze-request";
import {
  cancelOldRing,
  isOldRingId,
  performAlertPress,
  pressOf,
} from "@/stores/tasks/alert-actions";
import { retireOldAlarmState } from "@/lib/alerts/old-alarm-state";
import { recordBreadcrumb } from "@/lib/breadcrumbs";
import { TASKS_KEY } from "@/stores/tasks/query";
import { openTaskStore } from "@/stores/tasks/open-store";

export function useAlertResponses(queryClient: QueryClient): void {
  useEffect(() => {
    const handle = (alert: AlertResponse) => {
      if (alert.button === SNOOZE_BUTTON) {
        const at = Date.now();
        void (async () => {
          await retireOldAlarmState().catch(() => false);
          if (isOldRingId(alert.taskId)) {
            await cancelOldRing(alert);
            return;
          }
          requestSnooze({
            taskId: alert.taskId,
            base: alert.base,
            name: alert.name,
            at,
          });
        })();
        return;
      }
      if (alert.button != null) {
        const press = pressOf(alert);
        if (press != null) {
          recordBreadcrumb("press", "listener");
          void (async () => {
            await retireOldAlarmState().catch(() => false);
            await performAlertPress(openTaskStore(), press);
            await queryClient.invalidateQueries({ queryKey: [TASKS_KEY] });
          })();
        }
        return;
      }
      if (isOldRingId(alert.taskId)) {
        void retireOldAlarmState()
          .catch(() => false)
          .then(() => cancelOldRing(alert));
        openLists();
        return;
      }
      if (alert.base != null) {
        void acknowledgeRing({ taskId: alert.taskId, base: alert.base });
      }
      openTask(alert.taskId);
    };
    const last = takeAlertResponse();
    if (last != null) {
      handle(last);
    }
    const subscription = addAlertResponseListener(handle);
    return () => subscription.remove();
  }, [queryClient]);
}
