import * as React from "react";
import { renderHook } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";
import type { VaultWriter } from "@/lib/vault/adapter";
import { MEMORY_ROOT, createMemoryVault } from "@/lib/vault/adapters/memory";
import { tasksKey, type TaskListData } from "../query";
import { TaskStoreContext } from "../store-context";
import { createVaultTaskStore } from "../vault-store";
import type { TaskItem } from "@/types/task";

// A drop writes its note and the row lands in the cache a tick later.
// These drops are held before either note exists, so the cache stays
// empty and only the one lane keeps the second name apart.

vi.mock("../reminder-sync", () => ({
  syncTaskReminders: async () => undefined,
  acknowledgeRingNow: async () => undefined,
  acknowledgeRing: async () => undefined,
  inTurn: <T,>(work: () => Promise<T>) => work(),
  reconcileTask: async () => undefined,
}));

vi.mock("@/lib/vault/vault-provider", () => ({
  useVault: () => ({ adapter: null, root: "memory://vault" }),
}));

import { usePlaceEvergreen } from "./use-evergreen";

const EVERGREEN_TEXT =
  '---\nkind: "[[series]]"\ncreated: 2026-10-01\nmakes: "[[tasks]]"\n---\n';

function evergreen(): TaskItem {
  const uri = `${MEMORY_ROOT}/Dock/Read a novel.md`;
  return {
    id: uri,
    rev: "",
    name: "Read a novel",
    data: { kind: "[[series]]", created: "2026-10-01", makes: "[[tasks]]" },
    body: "",
  };
}

function place() {
  const vault = createMemoryVault({
    "Dock/Other.md": "x\n",
    "Dock/Read a novel.md": EVERGREEN_TEXT,
  });
  const gate = Promise.withResolvers<void>();
  const held: VaultWriter = {
    ...vault,
    async create(folderUri, fileName, text) {
      await gate.promise;
      return vault.create(folderUri, fileName, text);
    },
  };
  const store = createVaultTaskStore(held, MEMORY_ROOT);
  const client = new QueryClient();
  client.setQueryData<TaskListData>(tasksKey(MEMORY_ROOT), {
    tasksDir: `${MEMORY_ROOT}/Dock`,
    tasks: [],
    lists: [],
    broken: [],
  });
  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={client}>
      <TaskStoreContext.Provider value={store}>{children}</TaskStoreContext.Provider>
    </QueryClientProvider>
  );
  return {
    vault,
    open: gate.resolve,
    drop: renderHook(() => usePlaceEvergreen(), { wrapper }).result,
  };
}

function dated(vault: ReturnType<typeof createMemoryVault>): string[] {
  return Object.keys(vault.hooks.files())
    .filter((path) => path.startsWith("Dock/Read a novel 2026-10-28"))
    .map((path) => path.slice("Dock/".length))
    .sort();
}

describe("two drops in one tick", () => {
  it("takes ADR 0027's counter before either row lands", async () => {
    const { vault, open, drop } = place();

    const first = drop.current(evergreen(), "2026-10-28");
    const second = drop.current(evergreen(), "2026-10-28");
    await new Promise<void>((resolve) => setTimeout(resolve, 0));

    expect(dated(vault)).toEqual([]);

    open();
    await Promise.all([first, second]);

    expect(dated(vault)).toEqual([
      "Read a novel 2026-10-28 2.md",
      "Read a novel 2026-10-28.md",
    ]);
  });
});
