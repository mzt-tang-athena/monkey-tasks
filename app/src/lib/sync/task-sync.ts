import { AppState } from "react-native";
import {
  onTaskDbCommit,
  openTaskClock,
  openTaskDb,
  prepareTaskDb,
} from "@/lib/task-db/open";
import { loadSyncConfig } from "./config";
import { probeLog } from "./probe";
import { createSyncService, type SyncService } from "./service";

let service: SyncService | null = null;

export function taskSync(): SyncService {
  if (service === null) {
    service = createSyncService({
      db: openTaskDb(),
      clock: openTaskClock(),
      config: loadSyncConfig,
      fetch: (input, init) => fetch(input, init),
      now: Date.now,
      setTimer: (fn, ms) => {
        const id = setTimeout(fn, ms);
        return () => clearTimeout(id);
      },
    });
  }
  return service;
}

// The browser opens its database asynchronously, so a screen asks here
// for a service that is safe to use.
export async function readyTaskSync(): Promise<SyncService> {
  await prepareTaskDb();
  return taskSync();
}

function wireTaskSync(): () => void {
  const pull = () => {
    try {
      if (loadSyncConfig() !== null) {
        void taskSync().sync();
      }
    } catch {
    }
  };
  const stopCommits = onTaskDbCommit(() => service?.noteWrite());
  const subscription = AppState.addEventListener("change", (state) => {
    if (state === "active") {
      pull();
    }
  });
  pull();
  return () => {
    stopCommits();
    subscription.remove();
  };
}

export function startTaskSync(): () => void {
  let stopped = false;
  let unwire: () => void = () => undefined;
  void prepareTaskDb().then(
    () => {
      if (!stopped) {
        unwire = wireTaskSync();
      }
    },
    () => undefined,
  );
  return () => {
    stopped = true;
    unwire();
  };
}

export async function pushAfterPress(): Promise<void> {
  try {
    if (loadSyncConfig() !== null) {
      probeLog(`press push ${JSON.stringify(await taskSync().pushOnce())}`);
    }
  } catch {
  }
}
