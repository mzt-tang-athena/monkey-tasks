import * as React from "react";
import { prepareTaskDb } from "@/lib/task-db/open";
import type { SyncStatus } from "./state";
import { taskSync } from "./task-sync";

const REFRESH_MS = 10_000;

type Reading = {
  status: SyncStatus | null;
  now: number;
  unavailable: string | null;
};

export function useSyncStatus(): Reading {
  const [state, setState] = React.useState<Reading>(() => ({
    status: null,
    now: Date.now(),
    unavailable: null,
  }));
  React.useEffect(() => {
    let off: (() => void) | null = null;
    let timer: ReturnType<typeof setInterval> | null = null;
    let cancelled = false;
    const read = () => {
      try {
        setState({
          status: taskSync().status(),
          now: Date.now(),
          unavailable: null,
        });
      } catch (error) {
        setState({
          status: null,
          now: Date.now(),
          unavailable: error instanceof Error ? error.message : String(error),
        });
      }
    };
    prepareTaskDb().then(
      () => {
        if (cancelled) {
          return;
        }
        try {
          off = taskSync().subscribe(read);
        } catch {
        }
        read();
        timer = setInterval(read, REFRESH_MS);
      },
      (error: unknown) => {
        if (!cancelled) {
          setState({
            status: null,
            now: Date.now(),
            unavailable: error instanceof Error ? error.message : String(error),
          });
        }
      },
    );
    return () => {
      cancelled = true;
      off?.();
      if (timer !== null) {
        clearInterval(timer);
      }
    };
  }, []);
  return state;
}
