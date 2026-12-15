import { AppState, Platform } from "react-native";
import { onTaskDbCommit, openTaskClock, openTaskDb } from "@/lib/task-db/open";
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

export function startTaskSync(): () => void {
  if (Platform.OS === "web") {
    return () => undefined;
  }
  const pull = () => {
    try {
      if (loadSyncConfig() !== null) {
        void taskSync().sync();
      }
    } catch {
    }
  };
  const stopCommits = onTaskDbCommit(() => taskSync().noteWrite());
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

export async function pushAfterPress(): Promise<void> {
  try {
    if (loadSyncConfig() !== null) {
      probeLog(`press push ${JSON.stringify(await taskSync().pushOnce())}`);
    }
  } catch {
  }
}
