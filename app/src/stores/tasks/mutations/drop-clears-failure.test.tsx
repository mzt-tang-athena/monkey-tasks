import * as React from "react";
import { renderHook } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  loadActionFailures,
  recordActionFailure,
} from "@/lib/alerts/action-failures";
import { sharedFakeAppFiles } from "@/testing/fake-app-files";
import { testTaskDb } from "@/testing/task-db";
import type { TaskEdit } from "@/types/task";
import { tasksKey, type TaskListData } from "../query";
import { TaskStoreContext } from "../store-context";

// A drop in the app, from the editor's status picker or a drag onto
// the Board's Dropped header. Both write through the shared vault
// mutation, which clears the failure a Didn't do press left on the
// same task, because that failure is then moot.

const world = vi.hoisted(() => ({ cleared: [] as string[] }));

vi.mock("react-native", () => ({ Platform: { OS: "android" } }));
vi.mock("expo-file-system", async () => {
  const { sharedFakeAppFiles: files } = await import("@/testing/fake-app-files");
  return { File: files.File, Paths: { document: files.document } };
});
vi.mock("@/lib/notifications", () => ({
  clearActionFailureNotice: async (id: string) => {
    world.cleared.push(id);
  },
}));
vi.mock("../reminder-sync", () => ({
  syncTaskReminders: async () => undefined,
  acknowledgeRingNow: async () => undefined,
  acknowledgeRing: async () => undefined,
  inTurn: <T,>(work: () => Promise<T>) => work(),
  reconcileTask: async () => undefined,
}));

import { useEditTask } from "./use-edit-task";
import { usePatchTask } from "./use-patch-task";

const draft: TaskEdit = {
  name: "Call Mum",
  status: "[[active]]",
  due: null,
  recurrence: null,
  list: null,
  reminders: [],
  alertWeight: "quiet",
  body: "Body.\n",
};

let uri = "";

async function setup() {
  const { store, idOf } = testTaskDb({
    "Deeds/Call Mum.md":
      '---\nkind: "[[deeds]]"\nstatus: "[[active]]"\ncreated: 2026-11-20\ntitle: Call Mum\n---\nBody.\n',
  });
  uri = idOf("Call Mum");
  const client = new QueryClient();
  const snapshot = await store.load();
  const row = snapshot.tasks.find((task) => task.id === uri);
  if (row == null) {
    throw new Error("the seeded note did not load as a row");
  }
  client.setQueryData<TaskListData>(tasksKey(), snapshot);
  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={client}>
      <TaskStoreContext.Provider value={store}>{children}</TaskStoreContext.Provider>
    </QueryClientProvider>
  );
  for (const kind of ["drop", "done"] as const) {
    recordActionFailure({
      id: `${uri}|${kind}`,
      taskId: uri,
      name: "Call Mum",
      action: { kind },
      message: "disk full",
      at: 1,
    });
  }
  return {
    row,
    edit: renderHook(() => useEditTask(), { wrapper }).result,
    patch: renderHook(() => usePatchTask(), { wrapper }).result,
  };
}

beforeEach(() => {
  world.cleared.length = 0;
  sharedFakeAppFiles.reset();
});

describe("a drop in the app", () => {
  it("clears a failed Didn't do press when the editor drops the task", async () => {
    const { row, edit } = await setup();

    await edit.current(row, { ...draft, status: "[[dropped]]" });

    expect(loadActionFailures().map((entry) => entry.id)).toEqual([
      `${uri}|done`,
    ]);
    expect(world.cleared).toEqual([`${uri}|drop`]);
  });

  it("clears it when a Board drag patches the status to dropped", async () => {
    const { row, patch } = await setup();

    await patch.current(row, { status: "[[dropped]]" });

    expect(loadActionFailures().map((entry) => entry.id)).toEqual([
      `${uri}|done`,
    ]);
    expect(world.cleared).toEqual([`${uri}|drop`]);
  });

  it("keeps the record when the write leaves the task in another status", async () => {
    const { row, edit, patch } = await setup();

    await edit.current(row, { ...draft, status: "[[active]]" });
    await patch.current(row, { status: "[[someday]]" });

    expect(loadActionFailures()).toHaveLength(2);
    expect(world.cleared).toEqual([]);
  });
});
