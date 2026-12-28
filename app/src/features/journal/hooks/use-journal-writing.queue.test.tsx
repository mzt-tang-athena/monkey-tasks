import * as React from "react";
import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { dailyPath } from "@/lib/journal/daily-note";
import { journalPage } from "@/lib/journal/format";
import { fieldPlace } from "@/lib/journal/writing";
import { createMemoryVault, type MemoryVault } from "@/lib/vault/adapters/memory";
import { resetLane } from "@/lib/vault/lane";
import { NoteChangedError } from "@/lib/vault/notes";
import { useJournalNote } from "@/stores/journal/use-journal-note";
import { useJournalWriting } from "@/testing/journal-writing";

const held = vi.hoisted(() => ({ vault: null as MemoryVault | null }));

vi.mock("@/lib/vault/vault-provider", async () => {
  const { MEMORY_ROOT: root } = await import("@/lib/vault/adapters/memory");
  return { useVault: () => ({ adapter: held.vault, root, booted: true }) };
});

const day = "2026-12-25";
const breakfast = "9:00\n- breakfast\n";

type Outcome = "lands" | "fails" | "finds the note changed" | "lands, then reports an error";

beforeEach(() => {
  resetLane();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(`${day}T22:00:20`));
});

afterEach(() => {
  vi.useRealTimers();
});

async function openScreen() {
  const vault = createMemoryVault({ [dailyPath(day)]: breakfast });
  held.vault = vault;
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity, gcTime: Infinity } },
  });
  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  const { result } = renderHook(
    () => {
      const writing = useJournalWriting(day);
      const read = useJournalNote(day);
      const page = React.useMemo(() => journalPage(day, read.text), [read.text]);
      const { follow } = writing;
      React.useEffect(() => {
        follow(page.blocks);
      }, [follow, page.blocks]);
      return { writing, read, page };
    },
    { wrapper },
  );
  const write = vault.write;
  const started: ((outcome: Outcome) => void)[] = [];
  vault.write = (...args) =>
    new Promise((resolve, reject) => {
      started.push((outcome) => {
        if (outcome === "fails") {
          reject(new Error("disk full"));
        } else if (outcome === "finds the note changed") {
          reject(new NoteChangedError(day));
        } else {
          const reportsError = outcome === "lands, then reports an error";
          write(...args).then(reportsError ? () => reject(new Error("answered late")) : resolve, reject);
        }
      });
    });
  const writing = () => result.current.writing;
  const quiet = () =>
    waitFor(() => {
      expect(client.isMutating()).toBe(0);
      expect(client.isFetching()).toBe(0);
    });
  const app = {
    writing,
    page: () => result.current.page,
    note: () => vault.hooks.read(dailyPath(day)) ?? "",
    lines: () => app.note().split("\n").filter((line) => line.startsWith("- ")),
    outside: (text: string) => vault.hooks.write(dailyPath(day), text),
    pageReadsTheNote: () => act(() => client.invalidateQueries()),
    act: (step: () => void) => act(async () => step()),
    writeStarts: () => waitFor(() => expect(started).toHaveLength(1)),
    writeEnds: async (outcome: Outcome) => {
      await app.writeStarts();
      await act(async () => started.shift()?.(outcome));
    },
    everyWriteLands: async () => {
      for (let idle = 0; idle < 3; idle += 1) {
        await act(async () => {
          await new Promise((resolve) => setTimeout(resolve, 0));
        });
        if (started.length > 0) {
          await act(async () => started.shift()?.("lands"));
          idle = -1;
        }
      }
      await quiet();
    },
  };
  await waitFor(() => expect(result.current.read.status).toBe("ready"));
  return app;
}

describe("a line saved again before its last save settled", () => {
  async function secondReturnInFlight() {
    const app = await openScreen();
    app.outside(`${breakfast}\n21:00\n- from the desktop\n`);
    await app.act(() => app.writing().edit(app.page().blocks, 0, 0));
    await app.act(() => app.writing().setText("breakfast\neggs"));
    await app.act(() => app.writing().save("breakfast\neggs\n"));
    await waitFor(() => expect(app.writing().toast).not.toBeNull());
    await app.act(() => app.writing().save("breakfast\neggs\n"));
    await app.writeStarts();
    return app;
  }

  const ways = {
    close: (app: Awaited<ReturnType<typeof openScreen>>) => app.writing().close(),
    Retry: (app: Awaited<ReturnType<typeof openScreen>>) => app.writing().toast?.retry(),
    Add: (app: Awaited<ReturnType<typeof openScreen>>) => app.writing().startMention(),
    "a tap on its block": (app: Awaited<ReturnType<typeof openScreen>>) =>
      app.writing().edit(app.page().blocks, 0, 0),
  };

  for (const [way, follow] of Object.entries(ways)) {
    it(`keeps every bullet when the save fails and ${way} was next`, async () => {
      const app = await secondReturnInFlight();
      await app.act(() => app.writing().setText("breakfast\neggs\ntoast"));
      await app.act(() => follow(app));
      app.outside(`${app.note()}\n21:03\n- from the desktop again\n`);
      await app.writeEnds("finds the note changed");
      await app.everyWriteLands();
      await app.act(() => app.writing().close());
      await app.everyWriteLands();
      await app.act(() => app.writing().toast?.retry());
      await app.everyWriteLands();

      expect(app.lines()).toEqual([
        "- breakfast",
        "- eggs",
        "- toast",
        "- from the desktop",
        "- from the desktop again",
      ]);
      expect(app.writing().toast).toBeNull();
    });
  }
});

describe("keys typed while a save is in flight", () => {
  it("land when the save reports an error after it landed and Add was next", async () => {
    const app = await openScreen();
    await app.act(() => app.writing().start());
    await app.act(() => app.writing().setText("eggs"));
    await app.act(() => app.writing().save("eggs\n"));
    await app.writeStarts();
    await app.act(() => app.writing().setText("eggs\ntoast"));
    await app.act(() => app.writing().startMention());
    await app.writeEnds("lands, then reports an error");
    await app.everyWriteLands();

    expect(app.lines()).toEqual(["- breakfast", "- eggs", "- toast"]);
    expect(app.writing().toast).toBeNull();
  });

  it("land when a retry of the line lands and Add was next", async () => {
    const app = await openScreen();
    await app.act(() => app.writing().start());
    await app.act(() => app.writing().setText("eggs"));
    await app.act(() => app.writing().save("eggs\n"));
    await app.writeEnds("fails");
    await waitFor(() => expect(app.writing().toast).not.toBeNull());
    await app.act(() => app.writing().save("eggs\n"));
    await app.writeStarts();
    await app.act(() => app.writing().setText("eggs\ntoast"));
    await app.act(() => app.writing().startMention());
    await app.everyWriteLands();

    expect(app.lines()).toEqual(["- breakfast", "- eggs", "- toast"]);
    expect(app.writing().toast).toBeNull();
  });

  it("land when the save fails and Add was next", async () => {
    const app = await openScreen();
    await app.act(() => app.writing().start());
    await app.act(() => app.writing().setText("eggs"));
    await app.act(() => app.writing().save("eggs\n"));
    await app.writeStarts();
    await app.act(() => app.writing().setText("eggs\ntoast"));
    await app.act(() => app.writing().startMention());
    await app.writeEnds("fails");
    await app.everyWriteLands();
    await app.act(() => app.writing().toast?.retry());
    await app.everyWriteLands();

    expect(app.lines()).toEqual(["- breakfast", "- eggs", "- toast"]);
    expect(app.writing().toast).toBeNull();
  });
});

describe("an old line whose save landed and then reported an error", () => {
  async function landedLate(text: string) {
    const app = await openScreen();
    await app.act(() => app.writing().edit(app.page().blocks, 0, 0));
    await app.act(() => app.writing().setText(text));
    await app.act(() => app.writing().save(`${text}\n`));
    await app.writeStarts();
    return app;
  }

  it("gains only the keys typed since when Add was next", async () => {
    const app = await landedLate("breakfast\neggs");
    await app.act(() => app.writing().setText("breakfast\neggs\ntoast"));
    await app.act(() => app.writing().startMention());
    await app.writeEnds("lands, then reports an error");
    await app.everyWriteLands();

    expect(app.lines()).toEqual(["- breakfast", "- eggs", "- toast"]);
    expect(app.writing().toast).toBeNull();
  });

  it("gains only the keys typed since when the save held two new bullets", async () => {
    const app = await landedLate("breakfast\neggs\ntoast");
    await app.writeEnds("lands, then reports an error");
    await app.act(() => app.writing().setText("breakfast\neggs\ntoast\njam"));
    await app.act(() => app.writing().toast?.retry());
    await app.everyWriteLands();

    expect(app.lines()).toEqual(["- breakfast", "- eggs", "- toast", "- jam"]);
    expect(app.writing().toast).toBeNull();
  });
});

it("takes a bullet another app deleted out of the field, after a failed save and one that landed", async () => {
  const app = await openScreen();
  await app.act(() => app.writing().edit(app.page().blocks, 0, 0));
  await app.act(() => app.writing().setText("breakfast\neggs"));
  await app.act(() => app.writing().save("breakfast\neggs"));
  await app.writeEnds("fails");
  await app.act(() => app.writing().setText("breakfast\neggs\ntoast"));
  await app.act(() => app.writing().save("breakfast\neggs\ntoast"));
  await app.everyWriteLands();
  app.outside("9:00\n- breakfast\n- eggs\n");
  await app.pageReadsTheNote();
  await waitFor(() => expect(app.page().blocks[0].entries).toHaveLength(2));

  expect(app.writing().editor?.text).toBe("breakfast\neggs");
});

it("saves keys typed since a close when a second close follows at once", async () => {
  const app = await openScreen();
  await app.act(() => app.writing().start());
  await app.act(() => app.writing().setText("eggs"));
  await app.act(() => app.writing().close());
  await app.writeStarts();
  await app.act(() => app.writing().setText("eggs\ntoast"));
  await app.act(() => app.writing().close());
  await app.everyWriteLands();

  expect(app.lines()).toEqual(["- breakfast", "- eggs", "- toast"]);
  expect(app.writing().editor).toBeNull();
});

it("reopens a line tapped in the frame of its Return, with the caret on the tapped bullet", async () => {
  const app = await openScreen();
  const drawn = app.page().blocks;
  await app.act(() => app.writing().edit(drawn, 0, 0));
  await app.act(() => app.writing().setText("porridge\njam\nbreakfast"));
  await app.act(() => {
    app.writing().save("porridge\njam\nbreakfast\n");
    app.writing().edit(drawn, 0, 0);
  });
  await app.everyWriteLands();

  expect(app.writing().editor?.text).toBe("porridge\njam\nbreakfast");
  expect(app.writing().caret).toBe("porridge\njam\nbreakfast".length);
});

describe("a tap on a line whose first save has not landed", () => {
  async function tappedWhileSaving() {
    const app = await openScreen();
    await app.act(() => app.writing().start());
    await app.act(() => app.writing().setText("eggs"));
    await app.act(() => app.writing().save("eggs\n"));
    await app.writeStarts();
    await app.act(() => app.writing().startMention());
    await app.act(() => app.writing().edit(app.page().blocks, 1, 0));
    return app;
  }

  it("opens the same line again with the caret on the tapped bullet", async () => {
    const app = await tappedWhileSaving();
    expect(app.writing().editor?.text).toBe("eggs");
    expect(app.writing().caret).toBe("eggs".length);
    await app.act(() => app.writing().setText("eggs\ntoast"));
    await app.act(() => app.writing().close());
    await app.everyWriteLands();
    expect(app.lines()).toEqual(["- breakfast", "- eggs", "- toast"]);
  });

  it("stays open when the save of the close before the tap lands", async () => {
    const app = await openScreen();
    await app.act(() => app.writing().start());
    await app.act(() => app.writing().setText("eggs"));
    await app.act(() => app.writing().close());
    await app.writeStarts();
    await app.act(() => app.writing().edit(app.page().blocks, 1, 0));
    await app.everyWriteLands();

    expect(app.writing().editor?.text).toBe("eggs");
    expect(app.lines()).toEqual(["- breakfast", "- eggs"]);
  });

  it("opens the waiting line when the page shows that its save landed after all", async () => {
    const app = await openScreen();
    await app.act(() => app.writing().start());
    await app.act(() => app.writing().setText("eggs"));
    await app.act(() => app.writing().save("eggs\n"));
    await app.act(() => app.writing().startMention());
    await app.writeEnds("lands, then reports an error");
    await app.act(() => app.writing().setText("tea"));
    await app.act(() => app.writing().save("tea\n"));
    await waitFor(() => expect(app.page().blocks).toHaveLength(2));

    await app.act(() => app.writing().edit(app.page().blocks, 1, 0));
    expect(fieldPlace(app.writing().editor, app.page().blocks)).toBe(1);
    await app.act(() => app.writing().setText("eggs\ntoast"));
    await app.act(() => app.writing().close());
    await app.everyWriteLands();
    await app.act(() => app.writing().toast?.retry());
    await app.everyWriteLands();

    expect(app.lines()).toEqual(["- breakfast", "- eggs", "- toast", "- tea"]);
    expect(app.writing().toast).toBeNull();
  });

  it("writes one copy when that save and the next both fail", async () => {
    const app = await tappedWhileSaving();
    await app.act(() => app.writing().setText("eggs\ntoast"));
    await app.act(() => app.writing().close());
    await app.writeEnds("fails");
    await app.writeEnds("fails");
    await app.everyWriteLands();
    await app.act(() => app.writing().toast?.retry());
    await app.everyWriteLands();

    expect(app.lines()).toEqual(["- breakfast", "- eggs", "- toast"]);
    expect(app.writing().toast).toBeNull();
  });
});
