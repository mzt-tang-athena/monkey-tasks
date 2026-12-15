import * as React from "react";
import type { SyncStatus } from "./state";
import { taskSync } from "./task-sync";

const REFRESH_MS = 10_000;

/**
 * The sync status, live. It reads again when the service announces a
 * write or a run, and every ten seconds so "3 min ago" keeps up. The
 * second value is the time the read was made, for the label.
 */
export function useSyncStatus(): { status: SyncStatus | null; now: number } {
  const [state, setState] = React.useState<{
    status: SyncStatus | null;
    now: number;
  }>(() => ({ status: null, now: Date.now() }));
  React.useEffect(() => {
    let off: (() => void) | null = null;
    const read = () => {
      try {
        setState({ status: taskSync().status(), now: Date.now() });
      } catch {
        setState({ status: null, now: Date.now() });
      }
    };
    try {
      off = taskSync().subscribe(read);
    } catch {
      // The database would not open. The card shows no status.
    }
    read();
    const timer = setInterval(read, REFRESH_MS);
    return () => {
      off?.();
      clearInterval(timer);
    };
  }, []);
  return state;
}
