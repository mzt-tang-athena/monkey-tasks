import * as React from "react";
import { renderHook } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";
import { MEMORY_ROOT } from "@/lib/vault/adapters/memory";
import { tasksKey, type TaskListData } from "../query";
import type { TaskItem } from "@/types/task";

// A drop writes its note and the row lands in the cache a tick later.
// These drops never land, so the cache stays empty and only the claim
// keeps the second name apart.

const state = vi.hoisted(() => ({
  drafts: [] as { fileName: string }[],
}));

vi.mock("./use-capture-task", () => ({
  useCreateNote: () => (draft: { fileName: string }) => {
    state.drafts.push(draft);
    return new Promise<void>(() => undefined);
  },
}));

vi.mock("@/lib/vault/vault-provider", () => ({
  useVault: () => ({ adapter: null, root: "memory://vault" }),
}));

import { usePlaceEvergreen } from "./use-evergreen";

function evergreen(): TaskItem {
  const uri = `${MEMORY_ROOT}/Dock/Read a novel.md`;
  return {
    id: uri,
    uri,
    fileName: "Read a novel.md",
    name: "Read a novel",
    text: "",
    data: { kind: "[[series]]", created: "2026-10-01", makes: "[[tasks]]" },
    body: "",
  };
}

function place() {
  const client = new QueryClient();
  client.setQueryData<TaskListData>(tasksKey(MEMORY_ROOT), {
    tasksDir: `${MEMORY_ROOT}/Dock`,
    tasks: [],
    lists: [],
    broken: [],
  });
  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return renderHook(() => usePlaceEvergreen(), { wrapper }).result;
}

describe("two drops in one tick", () => {
  it("takes ADR 0027's counter before either row lands", () => {
    state.drafts.length = 0;
    const drop = place();

    void drop.current(evergreen(), "2026-10-28");
    void drop.current(evergreen(), "2026-10-28");

    expect(state.drafts.map((draft) => draft.fileName)).toEqual([
      "Read a novel 2026-10-28.md",
      "Read a novel 2026-10-28 2.md",
    ]);
  });
});
