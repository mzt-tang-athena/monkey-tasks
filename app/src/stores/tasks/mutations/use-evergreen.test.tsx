import * as React from "react";
import { renderHook } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";
import { MEMORY_ROOT, createMemoryVault } from "@/lib/vault/adapters/memory";
import { tasksKey, type TaskListData } from "../query";
import { TaskStoreContext } from "../store-context";
import { createVaultTaskStore } from "../vault-store";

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

import { usePlaceEvergreen } from "./use-evergreen";
import type { TaskItem } from "@/types/task";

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

/** The dated notes of the evergreen in the vault, by name. */
function names(vault: ReturnType<typeof createMemoryVault>): string[] {
  return Object.keys(vault.hooks.files())
    .filter((path) => path.startsWith("Dock/Read a novel 2026-10-28"))
    .map((path) => path.slice("Dock/".length))
    .sort();
}

function setup() {
  const vault = createMemoryVault({
    "Dock/Other.md": "x\n",
    "Dock/Read a novel.md": EVERGREEN_TEXT,
  });
  held.vault = vault;
  const store = createVaultTaskStore(vault, MEMORY_ROOT);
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
    place: renderHook(() => usePlaceEvergreen(), { wrapper }).result,
  };
}

describe("placing an evergreen", () => {
  it("writes a task that names its evergreen and its day", async () => {
    const { vault, place } = setup();

    await place.current(evergreen(), "2026-10-28");

    expect(names(vault)).toEqual(["Read a novel 2026-10-28.md"]);
    expect(vault.hooks.read("Dock/Read a novel 2026-10-28.md")).toContain(
      'series: "[[Read a novel]]"',
    );
  });

  it("takes ADR 0027's counter when two drops land in one tick", async () => {
    const { vault, place } = setup();

    await Promise.all([
      place.current(evergreen(), "2026-10-28"),
      place.current(evergreen(), "2026-10-28"),
    ]);

    expect(names(vault)).toEqual([
      "Read a novel 2026-10-28 2.md",
      "Read a novel 2026-10-28.md",
    ]);
  });

  it("counts a third drop on the same day after the first two", async () => {
    const { vault, place } = setup();

    await place.current(evergreen(), "2026-10-28");
    await place.current(evergreen(), "2026-10-28");
    await place.current(evergreen(), "2026-10-28");

    expect(names(vault)).toHaveLength(3);
    expect(names(vault)).toContain("Read a novel 2026-10-28 3.md");
  });
});
