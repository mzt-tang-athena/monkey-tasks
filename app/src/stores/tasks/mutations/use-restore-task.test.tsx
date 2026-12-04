import * as React from "react";
import { renderHook } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";
import { MEMORY_ROOT, createMemoryVault } from "@/lib/vault/adapters/memory";
import { tasksKey, type TaskListData } from "../query";
import { taskFromText } from "../task-notes";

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

const uri = `${MEMORY_ROOT}/Deeds/Fix the bike.md`;
const oldShape =
  '---\nkind: "[[tasks]]"\nstatus: "[[active]]"\ncreated: 2026-11-20\ntitle: Fix the bike\n---\nBody.\n';

describe("restoring a deleted deed", () => {
  it("reads a deed the 1.4 app rewrote as a deed, not a note to repair", async () => {
    const vault = createMemoryVault({ "Deeds/Other.md": "x\n" });
    held.vault = vault;
    const client = new QueryClient();
    client.setQueryData<TaskListData>(tasksKey(MEMORY_ROOT), {
      tasksDir: `${MEMORY_ROOT}/Tasks`,
      tasks: [],
      lists: [],
      broken: [],
    });
    const row = taskFromText(
      { id: uri, uri, fileName: "Fix the bike.md", name: "Fix the bike", folder: "deeds" },
      oldShape,
    )!;
    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
    const restore = renderHook(() => useRestoreTask(), { wrapper }).result;

    const restored = await restore.current({ row, text: oldShape });

    expect(restored.folder).toBe("deeds");
    expect(restored.errors).toBeUndefined();
    expect(restored.data?.status).toBe("[[active]]");
  });
});
