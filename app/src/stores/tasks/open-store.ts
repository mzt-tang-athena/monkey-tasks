import { Platform } from "react-native";
import {
  openTaskClock,
  openTaskDb,
  prepareTaskDb,
} from "@/lib/task-db/open";
import { createDbTaskStore, type DbHandle } from "./db-store";
import { installTaskTestHooks } from "./db-test-hooks";
import { ringsAt } from "./reminder-sync";
import type { TaskStore } from "./task-store";

let shared: TaskStore | null = null;
const pressed = new Set<() => void>();

function handleNow(): DbHandle {
  return { db: openTaskDb(), clock: openTaskClock() };
}

async function handleLater(): Promise<DbHandle> {
  await prepareTaskDb();
  return handleNow();
}

export function onTaskPress(listener: () => void): () => void {
  pressed.add(listener);
  return () => {
    pressed.delete(listener);
  };
}

/**
 * The one store of the JS runtime. A screen and a headless task share
 * it, and so share the database handle.
 */
export function openTaskStore(): TaskStore {
  if (shared === null) {
    let hooks: ReturnType<typeof installTaskTestHooks>;
    const open = async (): Promise<DbHandle> => {
      const handle = await handleLater();
      hooks ??= installTaskTestHooks(handle.db, handle.clock);
      return handle;
    };
    const store = createDbTaskStore(open, {
      ringsAt: (task, base) => ringsAt(task, base),
      get hooks() {
        return hooks;
      },
      openNow: Platform.OS === "web" ? undefined : handleNow,
    });
    shared = {
      ...store,
      press: async (given) => {
        try {
          return await store.press(given);
        } finally {
          for (const listener of pressed) {
            listener();
          }
        }
      },
    };
  }
  return shared;
}
