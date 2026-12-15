import { AppState, Platform } from "react-native";
import { onTaskDbCommit, openTaskClock, openTaskDb } from "@/lib/task-db/open";
import { loadSyncConfig } from "./config";
import { probeLog } from "./probe";
import { createSyncService, type SyncService } from "./service";

let service: SyncService | null = null;

/**
 * The runtime's one sync loop. A screen and a headless task share it,
 * as they share the database handle. The first call opens the database.
 */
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

/**
 * Start syncing for a screen: push after a write, pull on open and when
 * the app returns to the front. Nothing opens the database until a
 * server is saved or a write happens. It never throws.
 */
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
      // A broken database shows where it is read, not here.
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

/**
 * A headless press pushes once, then ends. It sends what the press
 * wrote, with a short timeout, and never throws: the press is done
 * either way, and the unsent count stays for the next open to send.
 */
export async function pushAfterPress(): Promise<void> {
  try {
    if (loadSyncConfig() !== null) {
      probeLog(`press push ${JSON.stringify(await taskSync().pushOnce())}`);
    }
  } catch {
    // The press already landed. The next open pushes the rest.
  }
}
