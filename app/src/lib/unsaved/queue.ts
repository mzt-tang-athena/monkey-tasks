export type UnsavedAction = { label: string; accessibilityLabel: string; onPress: () => void };

export type UnsavedEntry = {
  key: string;
  failedAt: number;
  message: string;
  quote?: string;
  reason?: string;
  tone?: "danger" | "info";
  onItsOwnScreen?: boolean;
  actions: [UnsavedAction] | [UnsavedAction, UnsavedAction];
};

export type UnsavedQueue = Readonly<Record<string, readonly UnsavedEntry[]>>;

export const NOTHING_UNSAVED: UnsavedQueue = {};

export function report(
  queue: UnsavedQueue,
  owner: string,
  entries: readonly UnsavedEntry[],
): UnsavedQueue {
  if (entries.length === 0 && queue[owner] == null) {
    return queue;
  }
  const { [owner]: _before, ...others } = queue;
  return entries.length === 0 ? others : { ...others, [owner]: entries };
}

export function lastToFail(
  queue: UnsavedQueue,
): { entry: UnsavedEntry; others: number } | null {
  const waiting = Object.values(queue)
    .flat()
    .filter(({ onItsOwnScreen }) => onItsOwnScreen !== true);
  return waiting.length === 0
    ? null
    : {
        entry: waiting.reduce((last, each) => (each.failedAt > last.failedAt ? each : last)),
        others: waiting.length - 1,
      };
}
