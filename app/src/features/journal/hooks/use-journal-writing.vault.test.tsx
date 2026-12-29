import * as React from "react";
import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { dailyPath } from "@/lib/journal/daily-note";
import { parseDailyNote } from "@/lib/journal/format";
import { createMemoryVault, MEMORY_ROOT, type MemoryVault } from "@/lib/vault/adapters/memory";
import { resetLane } from "@/lib/vault/lane";
import { journalKey } from "@/stores/journal/query";
import { useJournalWriting } from "@/testing/journal-writing";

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

function setup(note = page, isFood: (name: string) => boolean = () => false) {
  const vault = createMemoryVault({ [dailyPath(day)]: note });
  held.vault = vault;
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const key = journalKey(MEMORY_ROOT, day);
  client.setQueryData(key, note);
  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  const view = renderHook(() => useJournalWriting(day, isFood), { wrapper });
  const disk = () => vault.hooks.read(dailyPath(day)) ?? "";
  const reread = () => {
    act(() => {
      client.setQueryData(key, disk());
      view.result.current.follow(parseDailyNote(disk()));
    });
  };
  const outside = (text: string) => {
    vault.hooks.write(dailyPath(day), text);
    reread();
  };
  const unseen = (text: string) => vault.hooks.write(dailyPath(day), text);
  const cached = () => client.getQueryData<string>(key) ?? "";
  return { ...view, outside, unseen, reread, cached, disk };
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

  it("saves a lost line as a new block when Retry is tapped after the line closed", async () => {
    const { result, outside, disk } = setup();
    const changed = outsideChanges[0][1];
    act(() => result.current.edit(parseDailyNote(page), 0, 2));
    act(() => result.current.setText("One\nTwo\nThree\nTyped"));
    outside(changed);
    await act(async () => {
      result.current.close();
    });
    expect(result.current.editor).toBeNull();
    expect(result.current.toast).not.toBeNull();

    await act(async () => {
      result.current.toast?.retry();
    });
    await waitFor(() => expect(disk()).toBe(`${changed}\n9:00\n- One\n- Two\n- Three\n- Typed\n`));
    expect(result.current.toast).toBeNull();
  });

  it("keeps a lost line out of the note when another line saves", async () => {
    const { result, outside, disk } = setup();
    const changed = outsideChanges[0][1];
    act(() => result.current.edit(parseDailyNote(page), 0, 2));
    act(() => result.current.setText("One\nTwo\nThree\nTyped"));
    outside(changed);
    await act(async () => {
      result.current.close();
    });
    act(() => result.current.start());
    await act(async () => {
      result.current.save("other\n");
    });

    await waitFor(() => expect(disk()).toBe(`${changed}\n09:30\n- other\n`));
    expect(result.current.toast).not.toBeNull();
  });

  it("writes nothing for a line whose only change since its save is the food tag the save added", async () => {
    const { result, outside, reread, disk } = setup("", () => true);
    act(() => result.current.start());
    await act(async () => {
      result.current.save("had [[Egg]]\n");
    });
    await waitFor(() => expect(disk()).toBe("09:30\n- had [[Egg]] #food\n"));
    reread();
    const changed = "09:30\n- had [[Egg]] #food\n- two\n- three\n";
    outside(changed);
    await act(async () => {
      result.current.close();
    });

    expect(disk()).toBe(changed);
    expect(result.current.toast).toBeNull();
  });
});

describe("an untouched food-link block another app changed past finding", () => {
  it("writes nothing and raises no toast when it closes", async () => {
    const note = "9:00\n- had [[Egg]]\n- two\n- three\n";
    const { result, outside, disk } = setup(note, () => true);
    act(() => result.current.edit(parseDailyNote(note), 0, 0));
    const changed = "9:00\n- had [[Egg]]\n- 2\n- 3\n";
    outside(changed);
    await act(async () => {
      result.current.close();
    });

    expect(disk()).toBe(changed);
    expect(result.current.toast).toBeNull();
  });
});

describe("a retry for one line beside another open line", () => {
  const two = "9:00\n- a\n- b\n- c\n\n10:00\n- d\n- e\n- f\n";

  it("leaves the open line alone when its block was lost before the tap", async () => {
    const { result, unseen, reread, cached, disk } = setup(two);
    act(() => result.current.edit(parseDailyNote(two), 0, 0));
    act(() => result.current.setText("a\nb\nc\ntyped"));
    unseen("9:00\n- a\n- b\n- c\n\n10:00\n- d\n- E\n- F\n");
    await act(async () => {
      result.current.edit(parseDailyNote(cached()), 1, 0);
    });
    await waitFor(() => expect(result.current.toast).not.toBeNull());
    reread();

    await act(async () => {
      result.current.toast?.retry();
    });
    await waitFor(() => expect(disk()).toBe("9:00\n- a\n- b\n- c\n- typed\n\n10:00\n- d\n- E\n- F\n"));
    expect(result.current.toast).toBeNull();
  });

  it("saves only the failed line, not what the open line holds so far", async () => {
    const { result, outside, cached, disk } = setup(two);
    act(() => result.current.edit(parseDailyNote(two), 0, 0));
    act(() => result.current.setText("a\nb\nc\ntyped"));
    const changed = "9:00\n- A\n- B\n- c\n\n10:00\n- d\n- e\n- f\n";
    outside(changed);
    await act(async () => {
      result.current.edit(parseDailyNote(cached()), 1, 0);
    });
    act(() => result.current.setText("d\ne\nf\nmore"));

    await act(async () => {
      result.current.toast?.retry();
    });
    await waitFor(() => expect(disk()).toBe(`${changed}\n9:00\n- a\n- b\n- c\n- typed\n`));
    expect(result.current.editor?.text).toBe("d\ne\nf\nmore");
  });

  it("leaves the open line alone when its block was lost after the toast", async () => {
    const { result, outside, cached, disk } = setup(two);
    act(() => result.current.edit(parseDailyNote(two), 0, 0));
    act(() => result.current.setText("a\nb\nc\ntyped"));
    outside("9:00\n- A\n- B\n- c\n\n10:00\n- d\n- e\n- f\n");
    await act(async () => {
      result.current.edit(parseDailyNote(cached()), 1, 0);
    });
    expect(result.current.toast).not.toBeNull();
    const later = "9:00\n- A\n- B\n- c\n\n10:00\n- d\n- E\n- F\n";
    outside(later);

    await act(async () => {
      result.current.toast?.retry();
    });
    await waitFor(() => expect(disk()).toBe(`${later}\n9:00\n- a\n- b\n- c\n- typed\n`));
    expect(result.current.toast).toBeNull();
  });
});
