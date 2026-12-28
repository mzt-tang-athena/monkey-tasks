import * as React from "react";
import { prepareTaskDb, taskDbIsBusy } from "@/lib/task-db/open";
import { describeSyncError } from "./engine";
import type { SyncStatus } from "./state";
import { taskSync } from "./task-sync";

const REFRESH_MS = 10_000;

type Reading = {
  status: SyncStatus | null;
  now: number;
  unavailable: string | null;
};

function readNow(): Reading {
  if (taskDbIsBusy()) {
    return { status: null, now: Date.now(), unavailable: null };
  }
  try {
    return { status: taskSync().status(), now: Date.now(), unavailable: null };
  } catch {
    return { status: null, now: Date.now(), unavailable: null };
  }
}

export function useSyncStatus(): Reading {
  const [state, setState] = React.useState<Reading>(readNow);
  React.useEffect(() => {
    let off: (() => void) | null = null;
    let timer: ReturnType<typeof setInterval> | null = null;
    let cancelled = false;
    let prepared = false;
    const read = () => {
      if (cancelled) {
        return;
      }
      if (taskDbIsBusy()) {
        void prepareTaskDb().then(read);
        return;
      }
      try {
        setState({
          status: taskSync().status(),
          now: Date.now(),
          unavailable: null,
        });
      } catch (error) {
        if (!prepared) {
          return;
        }
        setState({
          status: null,
          now: Date.now(),
          unavailable: error instanceof Error ? error.message : String(error),
        });
      }
    };
    const begin = () => {
      if (cancelled) {
        return;
      }
      try {
        off?.();
      } catch {
      }
      off = null;
      try {
        off = taskSync().subscribe(read);
      } catch {
      }
      read();
      timer ??= setInterval(read, REFRESH_MS);
    };
    begin();
    prepareTaskDb().then(
      () => {
        if (cancelled) {
          return;
        }
        prepared = true;
        if (off === null) {
          begin();
        } else {
          read();
        }
      },
      (error: unknown) => {
        if (!cancelled) {
          setState({
            status: null,
            now: Date.now(),
            unavailable: describeSyncError(error),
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
