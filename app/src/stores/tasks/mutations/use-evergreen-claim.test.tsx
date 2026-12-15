import * as React from "react";
import { renderHook } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";
import { testTaskDb, type TestTaskDb } from "@/testing/task-db";
import { tasksKey, type TaskListData } from "../query";
import { TaskStoreContext } from "../store-context";

// A drop writes its row and the row lands in the cache a tick later.
// These drops are held before either row exists, so the cache stays
// empty and only the store's one transaction per write keeps the second
// name apart.

vi.mock("../reminder-sync", () => ({
  syncTaskReminders: async () => undefined,
  acknowledgeRingNow: async () => undefined,
  acknowledgeRing: async () => undefined,
  inTurn: <T,>(work: () => Promise<T>) => work(),
  reconcileTask: async () => undefined,
}));

import { usePlaceEvergreen } from "./use-evergreen";

const EVERGREEN_TEXT =
  '---\nkind: "[[series]]"\ncreated: 2026-10-01\nmakes: "[[tasks]]"\n---\n';

async function place() {
  const gate = Promise.withResolvers<void>();
  let holding = false;
  const world = testTaskDb(
    {
      "Tasks/Other.md": "x\n",
      "Tasks/Read a novel.md": EVERGREEN_TEXT,
    },
    {
      hooks: {
        delay: () => (holding ? gate.promise : Promise.resolve()),
        guard: () => undefined,
      },
    },
  );
  const client = new QueryClient();
  const snapshot = await world.store.load();
  const evergreen = snapshot.tasks.find((task) => task.name === "Read a novel");
  if (evergreen == null) {
    throw new Error("the evergreen did not load as a row");
  }
  client.setQueryData<TaskListData>(tasksKey(), {
    tasks: [],
    lists: [],
    broken: [],
  });
  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={client}>
      <TaskStoreContext.Provider value={world.store}>
        {children}
      </TaskStoreContext.Provider>
    </QueryClientProvider>
  );
  holding = true;
  return {
    world,
    evergreen,
    open: gate.resolve,
    drop: renderHook(() => usePlaceEvergreen(), { wrapper }).result,
  };
}

function dated(world: TestTaskDb): string[] {
  return Object.keys(world.files())
    .filter((path) => path.startsWith("Tasks/Read a novel 2026-10-28"))
    .map((path) => path.slice("Tasks/".length))
    .sort();
}

describe("two drops in one tick", () => {
  it("takes ADR 0027's counter before either row lands", async () => {
    const { world, evergreen, open, drop } = await place();

    const first = drop.current(evergreen, "2026-10-28");
    const second = drop.current(evergreen, "2026-10-28");
    await new Promise<void>((resolve) => setTimeout(resolve, 0));

    expect(dated(world)).toEqual([]);

    open();
    await Promise.all([first, second]);

    expect(dated(world)).toEqual([
      "Read a novel 2026-10-28 2.md",
      "Read a novel 2026-10-28.md",
    ]);
  });
});
