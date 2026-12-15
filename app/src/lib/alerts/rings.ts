import type { AlertWeight } from "@monkey-tasks/schemas";
import type { ButtonSet } from "./choices";

export type AlertRing = {
  /** Deterministic, so a rebuild replaces this ring instead of adding one. */
  id: string;
  /** The task note the ring belongs to. */
  taskId: string;
  /** The alarm minute in epoch ms, as `alarmTimes` returns it. */
  base: number;
  weight: AlertWeight;
  /** Which buttons the ring carries. */
  buttons: ButtonSet;
  /** When the ring sounds, in epoch ms. */
  when: number;
  title: string;
  body: string;
};

/** The same task minute always makes the same id. */
export function alertRingId(taskId: string, base: number): string {
  return `alert:${encodeURIComponent(taskId)}:${base}`;
}

export function alertRing(input: {
  taskId: string;
  base: number;
  weight: AlertWeight;
  buttons?: ButtonSet;
  title: string;
  body: string;
}): AlertRing {
  return {
    id: alertRingId(input.taskId, input.base),
    taskId: input.taskId,
    base: input.base,
    weight: input.weight,
    // The diagnostics screen's test ring keeps the plain shape.
    buttons: input.buttons ?? "full",
    when: input.base,
    title: input.title,
    body: input.body,
  };
}
