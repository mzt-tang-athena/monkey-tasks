import * as React from "react";
import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { dailyPath } from "@/lib/journal/daily-note";
import { parseDailyNote } from "@/lib/journal/format";
import { createMemoryVault, MEMORY_ROOT, type MemoryVault } from "@/lib/vault/adapters/memory";
import { resetLane } from "@/lib/vault/lane";
import { journalKey } from "@/stores/journal/query";
import { useJournalWriting } from "./use-journal-writing";

const day = "2026-12-25";
const held = vi.hoisted(() => ({ vault: null as MemoryVault | null }));

vi.mock("@/lib/vault/vault-provider", async () => {
  const { MEMORY_ROOT: root } = await import("@/lib/vault/adapters/memory");
  return { useVault: () => ({ adapter: held.vault, root, booted: true }) };
});

const page = "9:00\n- One\n- Two\n- Three\n";

const outsideChanges: [string, string][] = [
  ["rewrites two of its lines", "9:00\n- One\n- 2\n- 3\n"],
  ["adds two lines to it", "9:00\n- One\n- Two\n- Three\n- Four\n- Five\n"],
  ["adds a line to it and a block above", "8:00\n- Walk\n\n9:00\n- One\n- Two\n- Three\n- Four\n"],
];

function setup() {
  const vault = createMemoryVault({ [dailyPath(day)]: page });
  held.vault = vault;
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const key = journalKey(MEMORY_ROOT, day);
  client.setQueryData(key, page);
  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  const view = renderHook(() => useJournalWriting(day, () => false), { wrapper });
  const outside = (text: string) => {
    vault.hooks.write(dailyPath(day), text);
    act(() => {
      client.setQueryData(key, text);
      view.result.current.follow(parseDailyNote(text));
    });
  };
  const disk = () => vault.hooks.read(dailyPath(day));
  return { ...view, outside, disk };
}

beforeEach(() => {
  resetLane();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(`${day}T09:30:20`));
});

afterEach(() => {
  vi.useRealTimers();
});

describe("an open line whose block another app changed past finding", () => {
  for (const [change, text] of outsideChanges) {
    it(`writes nothing when it closes untouched after another app ${change}`, async () => {
      const { result, outside, disk } = setup();
      act(() => result.current.edit(parseDailyNote(page), 0, 2));
      outside(text);
      await act(async () => {
        result.current.close();
      });

      expect(disk()).toBe(text);
      expect(result.current.toast).toBeNull();
    });

    it(`keeps typed text and offers a retry after another app ${change}`, async () => {
      const { result, outside, disk } = setup();
      act(() => result.current.edit(parseDailyNote(page), 0, 2));
      act(() => result.current.setText("One\nTwo\nThree\nTyped"));
      outside(text);
      await act(async () => {
        result.current.save("One\nTwo\nThree\nTyped\n");
      });

      expect(disk()).toBe(text);
      expect(result.current.toast).not.toBeNull();
      expect(result.current.editor?.text).toBe("One\nTwo\nThree\nTyped\n");

      await act(async () => {
        result.current.toast?.retry();
      });
      await waitFor(() => expect(disk()).toBe(`${text}\n9:00\n- One\n- Two\n- Three\n- Typed\n`));
    });
  }

  it("keeps a rewritten line and offers a retry when it closes after another app changed its block", async () => {
    const { result, outside, disk } = setup();
    act(() => result.current.edit(parseDailyNote(page), 0, 2));
    act(() => result.current.setText("One\nTwo\nThree today"));
    outside(outsideChanges[0][1]);
    await act(async () => {
      result.current.close();
    });

    expect(disk()).toBe(outsideChanges[0][1]);
    expect(result.current.toast).not.toBeNull();
  });
});
