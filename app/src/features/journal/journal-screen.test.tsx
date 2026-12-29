import * as React from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { dailyPath } from "@/lib/journal/daily-note";
import { createMemoryVault, MEMORY_ROOT, type MemoryVault } from "@/lib/vault/adapters/memory";
import { resetLane } from "@/lib/vault/lane";
import { journalKey } from "@/stores/journal/query";
import JournalScreen from "./journal-screen";

const held = vi.hoisted(() => ({ vault: null as MemoryVault | null, sheet: false }));

vi.mock("@/lib/vault/vault-provider", async () => {
  const { MEMORY_ROOT: root } = await import("@/lib/vault/adapters/memory");
  return {
    useVault: () => ({ adapter: held.vault, root, booted: true, grant: async () => null }),
  };
});
vi.mock("expo-router", () => ({ useIsFocused: () => true }));
vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
vi.mock("react-native-keyboard-controller", () => ({
  useKeyboardState: (pick: (state: { height: number }) => number) => pick({ height: 0 }),
}));
vi.mock("@/components/motion/scroll-view", () => ({
  MotionScrollView: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
vi.mock("@/components/bottom-bar/bottom-bar", () => ({
  BottomBar: ({ action }: { action: React.ReactNode }) => <div>{action}</div>,
}));
vi.mock("@/components/bottom-bar/add-button", () => ({
  AddButton: ({ onPress }: { onPress: () => void }) => <button onClick={onPress}>Add a line</button>,
}));
vi.mock("@/components/motion/tap-area", () => ({
  TapArea: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
vi.mock("@/components/motion/less-motion", () => ({ useLessMotion: () => true }));
vi.mock("@/hooks/use-task-editor", () => ({
  useTaskEditor: () => ({ open: () => undefined, showing: held.sheet }),
}));
vi.mock("@/stores/references/use-references", () => ({ useReferenceNotes: () => ({ notes: [] }) }));
vi.mock("@/stores/tasks/task-state", () => {
  const none: never[] = [];
  return { useTaskList: () => none };
});
vi.mock("./components/reference-sheet", () => ({ ReferenceSheet: () => null }));

beforeEach(() => {
  resetLane();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-25T23:58:20"));
});

afterEach(() => {
  vi.useRealTimers();
});

it("holds the message of a line that landed until the task sheet closes", async () => {
  held.vault = createMemoryVault({ [dailyPath("2026-12-25")]: "9:00\n- breakfast\n" });
  const client = new QueryClient();
  const page = () => (
    <QueryClientProvider client={client}>
      <JournalScreen />
    </QueryClientProvider>
  );
  const first = render(page());
  await screen.findByText("breakfast");
  held.vault.hooks.failNext("write", "2026-12-25.md");
  fireEvent.click(screen.getByLabelText("Tap to write"));
  fireEvent.change(screen.getByLabelText("journal line"), { target: { value: "late" } });
  await act(async () => fireEvent.blur(screen.getByLabelText("journal line")));
  first.unmount();
  vi.setSystemTime(new Date("2026-12-26T08:00:00"));
  held.sheet = true;
  const next = render(page());
  await waitFor(() =>
    expect(held.vault?.hooks.read(dailyPath("2026-12-25"))).toContain("- late"),
  );
  const message = "Saved the line you wrote on Friday 25.";
  await act(async () => new Promise((done) => setTimeout(done, 0)));
  expect(screen.queryByText(message)).toBeNull();
  held.sheet = false;
  next.rerender(page());

  expect(await screen.findByText(message)).toBeTruthy();
});

describe("Add on a page that a line holds past midnight", () => {
  it("keeps the field on the page as it moves to the new day", async () => {
    const friday = "9:00\n- breakfast\n";
    const vault = createMemoryVault({ [dailyPath("2026-12-25")]: friday });
    held.vault = vault;
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false, staleTime: Infinity, gcTime: Infinity } },
    });
    client.setQueryData(journalKey(MEMORY_ROOT, "2026-12-25"), friday);
    render(
      <QueryClientProvider client={client}>
        <JournalScreen />
      </QueryClientProvider>,
    );
    fireEvent.click(screen.getByLabelText("Tap to write"));
    const field = screen.getByLabelText("journal line");
    fireEvent.change(field, { target: { value: "late" } });
    await act(async () => {
      vi.setSystemTime(new Date("2026-12-26T00:01:00"));
      document.dispatchEvent(new Event("visibilitychange", { bubbles: true }));
    });
    await waitFor(() => expect(client.isFetching()).toBe(0));
    expect(screen.getByText("breakfast")).toBeTruthy();

    vault.hooks.setLatency(20);
    fireEvent.click(screen.getByText("Add a line"));

    expect(screen.getByLabelText("journal line")).toBe(field);
    expect(field).toHaveProperty("value", "@");
    expect(screen.queryByText("breakfast")).toBeNull();
    await waitFor(() =>
      expect(vault.hooks.files()).toEqual({
        [dailyPath("2026-12-25")]: "9:00\n- breakfast\n\n23:58\n- late\n",
      }),
    );
  });
});
