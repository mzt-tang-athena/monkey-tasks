import * as React from "react";
import { renderHook } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";
import { testTaskDb, type TestTaskDb } from "@/testing/task-db";
import { tasksKey, type TaskListData } from "../query";
import { TaskStoreContext } from "../store-context";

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

/** The dated notes of the evergreen in the database, by name. */
function names(world: TestTaskDb): string[] {
  return Object.keys(world.files())
    .filter((path) => path.startsWith("Tasks/Read a novel 2026-10-28"))
    .map((path) => path.slice("Tasks/".length))
    .sort();
}

async function setup() {
  const world = testTaskDb({
    "Tasks/Other.md": "x\n",
    "Tasks/Read a novel.md": EVERGREEN_TEXT,
  });
  const client = new QueryClient();
  const snapshot = await world.store.load();
  const evergreen = snapshot.tasks.find((task) => task.name === "Read a novel");
  if (evergreen == null) {
    throw new Error("the evergreen did not load as a row");
  }
  client.setQueryData<TaskListData>(tasksKey(), snapshot);
  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={client}>
      <TaskStoreContext.Provider value={world.store}>
        {children}
      </TaskStoreContext.Provider>
    </QueryClientProvider>
  );
  return {
    world,
    evergreen,
    place: renderHook(() => usePlaceEvergreen(), { wrapper }).result,
  };
}

describe("placing an evergreen", () => {
  it("writes a task that names its evergreen and its day", async () => {
    const { world, evergreen, place } = await setup();

    await place.current(evergreen, "2026-10-28");

    expect(names(world)).toEqual(["Read a novel 2026-10-28.md"]);
    expect(world.read("Tasks/Read a novel 2026-10-28.md")).toContain(
      'series: "[[Read a novel]]"',
    );
  });

  it("takes ADR 0027's counter when two drops land in one tick", async () => {
    const { world, evergreen, place } = await setup();

    await Promise.all([
      place.current(evergreen, "2026-10-28"),
      place.current(evergreen, "2026-10-28"),
    ]);

    expect(names(world)).toEqual([
      "Read a novel 2026-10-28 2.md",
      "Read a novel 2026-10-28.md",
    ]);
  });

  it("counts a third drop on the same day after the first two", async () => {
    const { world, evergreen, place } = await setup();

    await place.current(evergreen, "2026-10-28");
    await place.current(evergreen, "2026-10-28");
    await place.current(evergreen, "2026-10-28");

    expect(names(world)).toHaveLength(3);
    expect(names(world)).toContain("Read a novel 2026-10-28 3.md");
  });
});
