import * as React from "react";
import { renderHook } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";
import { testTaskDb } from "@/testing/task-db";
import { tasksKey, type TaskListData } from "../query";
import { TaskStoreContext } from "../store-context";

vi.mock("react-native", () => ({ Platform: { OS: "android" } }));
vi.mock("../reminder-sync", () => ({
  syncTaskReminders: async () => undefined,
  acknowledgeRingNow: async () => undefined,
  acknowledgeRing: async () => undefined,
  inTurn: <T,>(work: () => Promise<T>) => work(),
  reconcileTask: async () => undefined,
}));

import { useRestoreTask } from "./use-restore-task";

const deedText =
  '---\nkind: "[[deeds]]"\nstatus: "[[active]]"\ncreated: 2026-11-20\ntitle: Fix the bike\n---\nBody.\n';

const deedExport =
  '---\nkind: "[[deeds]]"\ncreated: 2026-11-20\ntitle: Fix the bike\nstatus: "[[active]]"\n---\nBody.\n';

function withoutGenerated(text: string | null): string {
  return (text ?? "").replace(/^generated: .*\n/m, "");
}

/** Seed one note, delete it through the store, and return a restore hook. */
async function deleted(path: string, text: string) {
  const world = testTaskDb({ [path]: text, "Deeds/Other.md": "x\n" });
  const { store } = world;
  const snapshot = await store.load();
  const row = snapshot.tasks.find((task) => task.name === "Fix the bike");
  if (row == null) {
    throw new Error("the seeded note did not load as a row");
  }
  const gone = await store.remove(row.id);
  const client = new QueryClient();
  client.setQueryData<TaskListData>(tasksKey(), {
    tasks: [],
    lists: [],
    broken: [],
  });
  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={client}>
      <TaskStoreContext.Provider value={store}>{children}</TaskStoreContext.Provider>
    </QueryClientProvider>
  );
  const restore = renderHook(() => useRestoreTask(), { wrapper }).result;
  return { world, gone, restore };
}

describe("restoring a deleted deed", () => {
  it("puts a deed back as a deed with its status", async () => {
    const { world, gone, restore } = await deleted(
      "Deeds/Fix the bike.md",
      deedText,
    );
    expect(world.read("Deeds/Fix the bike.md")).toBeNull();

    const restored = await restore.current(gone);

    expect(withoutGenerated(world.read("Deeds/Fix the bike.md"))).toBe(
      deedExport,
    );
    expect(restored.errors).toBeUndefined();
    expect(restored.data?.kind).toBe("[[deeds]]");
    expect(restored.data?.status).toBe("[[active]]");
  });

  it("puts a task back under its own id and path", async () => {
    const text =
      '---\nkind: "[[tasks]]"\ncreated: 2026-11-20\ntitle: Fix the bike\n---\nBody.\n';
    const { world, gone, restore } = await deleted("Tasks/Fix the bike.md", text);
    expect(world.read("Tasks/Fix the bike.md")).toBeNull();

    const restored = await restore.current(gone);

    expect(restored.id).toBe(gone.row.id);
    expect(withoutGenerated(world.read("Tasks/Fix the bike.md"))).toBe(text);
    expect(world.read("Deeds/Fix the bike.md")).toBeNull();
  });
});
