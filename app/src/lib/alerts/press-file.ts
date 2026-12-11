import type { AlertAction } from "./actions";

/** One press on a reminder, as the app keeps it. */
export type Press = {
  uri: string;
  /** The alarm minute the pressed ring belongs to. */
  base?: number;
  action: AlertAction;
  /** The task's name, for a failure notice. */
  name: string;
  /** Names the press, so a repeat of it does nothing. */
  key: string;
  /** The press's time, so a replay names the same next note. */
  at: number;
};

/** How long a landed press keeps its file. */
export const PRESS_KEEP_MS = 6 * 60 * 60_000;

export function pressFileName(key: string): string {
  throw new Error(`pressFileName(${key}) is not implemented`);
}

export function keepPress(press: Press): boolean {
  throw new Error(`keepPress(${press.key}) is not implemented`);
}

export function listWaiting(now: number = Date.now()): Press[] {
  throw new Error(`listWaiting(${now}) is not implemented`);
}

export function markPressLanded(press: Press, now: number = Date.now()): void {
  throw new Error(`markPressLanded(${press.key}, ${now}) is not implemented`);
}

export function forgetPress(key: string): void {
  throw new Error(`forgetPress(${key}) is not implemented`);
}
