import * as React from "react";
import { act, renderHook } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { dailyPath } from "@/lib/journal/daily-note";
import type { JournalEdit } from "@/lib/journal/format";
import { createMemoryVault, MEMORY_ROOT, type MemoryVault } from "@/lib/vault/adapters/memory";
import { resetLane } from "@/lib/vault/lane";
import { NoteChangedError } from "@/lib/vault/notes";
import { journalKey } from "@/stores/journal/query";
import { addressIn } from "@/testing/block-address";
import { useSaveJournal } from "./use-save-journal";

const day = "2026-12-25";
const held = vi.hoisted(() => ({ vault: null as MemoryVault | null }));

vi.mock("@/lib/vault/vault-provider", async () => {
  const { MEMORY_ROOT: root } = await import("@/lib/vault/adapters/memory");
  return { useVault: () => ({ adapter: held.vault, root, booted: true }) };
});

function setup(note: string) {
  held.vault = createMemoryVault({ [dailyPath(day)]: note });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(journalKey(MEMORY_ROOT, day), note);
  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  const { result } = renderHook(() => useSaveJournal(day), { wrapper });
  return { save: result.current, client, vault: held.vault };
}

beforeEach(resetLane);

describe("useSaveJournal", () => {
  it("fails a save whose block the note no longer holds, so the page keeps the typed text", async () => {
    const note = "9:00\n- coffee\n";
    const { save, client, vault } = setup(note);
    const edit: JournalEdit = {
      kind: "block",
      at: addressIn("8:00\n- walk\n- tea\n", 0),
      lines: ["walk", "tea", "typed"],
      from: ["walk", "tea"],
    };
    const next = "9:00\n- coffee\n\n8:00\n- walk\n- tea\n- typed\n";
    client.setQueryData(journalKey(MEMORY_ROOT, day), next);

    let failure: unknown = null;
    await act(async () => {
      await save({ base: note, next, edit }).catch((error: unknown) => {
        failure = error;
      });
    });

    expect(failure).toBeInstanceOf(NoteChangedError);
    expect(client.getQueryData(journalKey(MEMORY_ROOT, day))).toBe(note);
    expect(vault.hooks.read(dailyPath(day))).toBe(note);
  });
});
