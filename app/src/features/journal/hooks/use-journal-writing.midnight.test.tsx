import * as React from "react";
import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { dailyPath } from "@/lib/journal/daily-note";
import { createMemoryVault, MEMORY_ROOT, type MemoryVault } from "@/lib/vault/adapters/memory";
import { resetLane } from "@/lib/vault/lane";
import { journalKey } from "@/stores/journal/query";
import { useJournalWriting } from "./use-journal-writing";

const held = vi.hoisted(() => ({ vault: null as MemoryVault | null }));

vi.mock("@/lib/vault/vault-provider", async () => {
  const { MEMORY_ROOT: root } = await import("@/lib/vault/adapters/memory");
  return { useVault: () => ({ adapter: held.vault, root, booted: true }) };
});

const friday = "2026-12-25";
const saturday = "2026-12-26";
const breakfast = "9:00\n- breakfast\n";
const late = `${breakfast}\n23:58\n- late\n`;

beforeEach(() => {
  resetLane();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(`${friday}T23:58:20`));
});

afterEach(() => {
  vi.useRealTimers();
});

describe("a new line that failed to save before midnight", () => {
  async function failedLine() {
    const vault = createMemoryVault({ [dailyPath(friday)]: breakfast });
    held.vault = vault;
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    client.setQueryData(journalKey(MEMORY_ROOT, friday), breakfast);
    client.setQueryData(journalKey(MEMORY_ROOT, saturday), "");
    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
    const view = renderHook(({ day }) => useJournalWriting(day), {
      wrapper,
      initialProps: { day: friday },
    });
    act(() => view.result.current.start());
    act(() => view.result.current.setText("late"));
    vault.hooks.failNext("write", `${friday}.md`);
    await act(async () => {
      view.result.current.save("late\n");
    });
    await waitFor(() => expect(view.result.current.toast).not.toBeNull());
    vi.setSystemTime(new Date(`${saturday}T00:01:00`));
    view.rerender({ day: saturday });
    return { ...view, vault };
  }

  it("saves to its own day when Retry is tapped after midnight", async () => {
    const { result, vault } = await failedLine();
    await act(async () => {
      result.current.toast?.retry();
    });

    await waitFor(() => expect(result.current.toast).toBeNull());
    await waitFor(() => expect(vault.hooks.files()).toEqual({ [dailyPath(friday)]: late }));
  });

  it("saves to its own day when it closes after midnight with no Retry", async () => {
    const { result, vault } = await failedLine();
    await act(async () => {
      result.current.close();
    });

    await waitFor(() => expect(result.current.editor).toBeNull());
    expect(vault.hooks.files()).toEqual({ [dailyPath(friday)]: late });
  });
});
