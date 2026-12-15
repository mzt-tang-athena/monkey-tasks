import * as React from "react";
import { renderHook } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";
import { MEMORY_ROOT, createMemoryVault } from "@/lib/vault/adapters/memory";
import { tasksKey, type TaskListData } from "../query";
import { TaskStoreContext } from "../store-context";
import { createVaultTaskStore } from "../vault-store";

vi.mock("react-native", () => ({ Platform: { OS: "android" } }));
vi.mock("../reminder-sync", () => ({
  syncTaskReminders: async () => undefined,
  acknowledgeRingNow: async () => undefined,
  acknowledgeRing: async () => undefined,
  inTurn: <T,>(work: () => Promise<T>) => work(),
  reconcileTask: async () => undefined,
}));

const held = vi.hoisted(() => ({ vault: null as unknown }));
vi.mock("@/lib/vault/vault-provider", () => ({
  useVault: () => ({ adapter: held.vault, root: "memory://vault" }),
}));

import { useRestoreTask } from "./use-restore-task";

const oldShape =
  '---\nkind: "[[tasks]]"\nstatus: "[[active]]"\ncreated: 2026-11-20\ntitle: Fix the bike\n---\nBody.\n';

/** Seed one note, delete it through the store, and return a restore hook. */
async function deleted(path: string, text: string, tasksDir: string) {
  const vault = createMemoryVault({ [path]: text, "Deeds/Other.md": "x\n" });
  held.vault = vault;
  const store = createVaultTaskStore(vault, MEMORY_ROOT);
  const snapshot = await store.load();
  const row = snapshot.tasks.find((task) => task.name === "Fix the bike");
  if (row == null) {
    throw new Error("the seeded note did not load as a row");
  }
  const gone = await store.remove(row.id);
  const client = new QueryClient();
  client.setQueryData<TaskListData>(tasksKey(MEMORY_ROOT), {
    tasksDir,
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
  return { vault, gone, restore };
}

describe("restoring a deleted deed", () => {
  it("reads a deed the 1.4 app rewrote as a deed, not a note to repair", async () => {
    const { vault, gone, restore } = await deleted(
      "Deeds/Fix the bike.md",
      oldShape,
      `${MEMORY_ROOT}/Tasks`,
    );
    expect(vault.hooks.read("Deeds/Fix the bike.md")).toBeNull();

    const restored = await restore.current(gone);

    expect(vault.hooks.read("Deeds/Fix the bike.md")).toBe(oldShape);
    expect(restored.errors).toBeUndefined();
    expect(restored.data?.status).toBe("[[active]]");
  });

  it("puts a Dock note back in Dock", async () => {
    const text =
      '---\nkind: "[[tasks]]"\ncreated: 2026-11-20\ntitle: Fix the bike\n---\nBody.\n';
    const { vault, gone, restore } = await deleted(
      "Dock/Fix the bike.md",
      text,
      `${MEMORY_ROOT}/Dock`,
    );

    const restored = await restore.current(gone);

    // Restore puts the note back where it was, never in a new home.
    expect(restored.id).toBe(gone.row.id);
    expect(vault.hooks.read("Dock/Fix the bike.md")).toBe(text);
    expect(vault.hooks.read("Tasks/Fix the bike.md")).toBeNull();
    expect(vault.hooks.read("Deeds/Fix the bike.md")).toBeNull();
  });
});
