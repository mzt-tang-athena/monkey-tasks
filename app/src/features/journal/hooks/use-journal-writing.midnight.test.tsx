import * as React from "react";
import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useToday } from "@/hooks/use-today";
import { dailyPath } from "@/lib/journal/daily-note";
import { journalPage } from "@/lib/journal/format";
import { createMemoryVault, MEMORY_ROOT, type MemoryVault } from "@/lib/vault/adapters/memory";
import { resetLane } from "@/lib/vault/lane";
import { journalKey } from "@/stores/journal/query";
import { useJournalNote } from "@/stores/journal/use-journal-note";
import { isoOf } from "@/utils/dates";
import { useJournalWriting } from "@/testing/journal-writing";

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

function openScreen(note: string | null = breakfast) {
  const vault = createMemoryVault(note == null ? {} : { [dailyPath(friday)]: note });
  held.vault = vault;
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity, gcTime: Infinity } },
  });
  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  const { result } = renderHook(
    () => {
      const writing = useJournalWriting(isoOf(useToday()));
      const read = useJournalNote(writing.day);
      const page = React.useMemo(() => journalPage(writing.day, read.text), [writing.day, read.text]);
      const { follow } = writing;
      React.useEffect(() => {
        follow(page.blocks);
      }, [follow, page.blocks]);
      return { writing, read, page };
    },
    { wrapper },
  );
  const screen = () => result.current;
  const settled = () =>
    waitFor(() => {
      expect(client.isMutating()).toBe(0);
      expect(client.isFetching()).toBe(0);
      expect(screen().read.status).toBe("ready");
    });
  const step = async (act_: () => void) => {
    await act(async () => act_());
    await settled();
  };
  const daily = (day: string) => vault.hooks.read(dailyPath(day));
  return {
    vault,
    screen,
    settled,
    step,
    daily,
    returnAt: (moment: string) =>
      step(() => {
        vi.setSystemTime(new Date(moment));
        document.dispatchEvent(new Event("visibilitychange", { bubbles: true }));
      }),
    failWrite: (day: string) => vault.hooks.failNext("write", `${day}.md`),
    type: (text: string) => step(() => screen().writing.setText(text)),
    open: () => step(() => screen().writing.start()),
    enter: (text: string) => step(() => screen().writing.save(text)),
    close: () => step(() => screen().writing.close()),
    retry: () => step(() => screen().writing.toast?.retry()),
  };
}

async function lateLineFailsToClose() {
  const app = openScreen();
  await app.settled();
  await app.open();
  await app.type("late");
  app.failWrite(friday);
  await app.close();
  expect(app.screen().writing.toast).not.toBeNull();
  return app;
}

describe("the page as the day turns", () => {
  it("stays on the day of the line being typed, then shows the new day once it closes", async () => {
    const app = openScreen();
    await app.settled();
    await app.open();
    await app.type("late");
    await app.returnAt(`${saturday}T00:01:00`);
    expect(app.screen().writing.day).toBe(friday);
    expect(app.screen().writing.editor?.text).toBe("late");

    await app.enter("late\nlater\n");
    await app.close();

    expect(app.screen().writing.day).toBe(saturday);
    expect(app.screen().page.blocks).toEqual([]);
    expect(app.vault.hooks.files()).toEqual({
      [dailyPath(friday)]: `${breakfast}\n23:58\n- late\n- later\n`,
    });
  });

  it("gives a line opened before midnight and typed after it to the new day", async () => {
    const app = openScreen();
    await app.settled();
    await app.open();
    await app.returnAt(`${saturday}T00:01:00`);
    expect(app.screen().writing.day).toBe(saturday);
    await app.type("early");
    await app.close();

    expect(app.vault.hooks.files()).toEqual({
      [dailyPath(friday)]: breakfast,
      [dailyPath(saturday)]: "00:01\n- early\n",
    });
  });

  it("writes nothing and shows no toast for a line opened before midnight and left untyped", async () => {
    const app = openScreen();
    await app.settled();
    await app.step(() => app.screen().writing.startMention());
    await app.returnAt(`${saturday}T00:01:00`);
    await app.close();

    expect(app.vault.hooks.files()).toEqual({ [dailyPath(friday)]: breakfast });
    expect(app.screen().writing.toast).toBeNull();
    expect(app.screen().writing.editor).toBeNull();
  });

  it("saves an edit of an old line to the note it was opened on", async () => {
    const app = openScreen();
    await app.settled();
    await app.step(() => app.screen().writing.edit(app.screen().page.blocks, 0, 0));
    await app.returnAt(`${saturday}T00:01:00`);
    await app.type("breakfast\ntea");
    await app.close();

    expect(app.vault.hooks.files()).toEqual({
      [dailyPath(friday)]: "9:00\n- breakfast\n- tea\n",
    });
    expect(app.screen().writing.day).toBe(saturday);
  });

  it("writes nothing for an old line opened before midnight and closed untouched", async () => {
    const app = openScreen();
    await app.settled();
    await app.step(() => app.screen().writing.edit(app.screen().page.blocks, 0, 0));
    await app.returnAt(`${saturday}T00:01:00`);
    await app.close();

    expect(app.vault.hooks.files()).toEqual({ [dailyPath(friday)]: breakfast });
    expect(app.screen().writing.toast).toBeNull();
  });
});

describe("a line whose close failed before midnight", () => {
  it("lands in its own note when the app returns the next day, and the page moves on", async () => {
    const app = await lateLineFailsToClose();
    await app.returnAt(`${saturday}T07:30:00`);

    expect(app.vault.hooks.files()).toEqual({ [dailyPath(friday)]: late });
    expect(app.screen().writing.toast).toBeNull();
    expect(app.screen().writing.day).toBe(saturday);
  });

  it("waits beside the new day's page, and its toast names its day", async () => {
    const app = await lateLineFailsToClose();
    expect(app.screen().writing.toast?.message).toBe(
      `Couldn't save the line. write failed: ${friday}.md`,
    );
    app.failWrite(friday);
    await app.returnAt(`${saturday}T07:30:00`);

    expect(app.screen().writing.day).toBe(saturday);
    expect(app.screen().writing.editor).toBeNull();
    expect(app.screen().writing.toast?.message).toBe(
      `Couldn't save the line for Friday 25. write failed: ${friday}.md`,
    );
    expect(app.vault.hooks.files()).toEqual({ [dailyPath(friday)]: breakfast });

    await app.retry();
    expect(app.vault.hooks.files()).toEqual({ [dailyPath(friday)]: late });
    expect(app.screen().writing.toast).toBeNull();
  });

  it("leaves the new day's own lines alone, and both notes end up right", async () => {
    const app = await lateLineFailsToClose();
    app.failWrite(friday);
    await app.returnAt(`${saturday}T07:30:00`);
    await app.open();
    await app.type("woke");
    await app.enter("woke\n");
    await app.close();

    await waitFor(() => expect(app.daily(friday)).toBe(late));
    expect(app.daily(saturday)).toBe("07:30\n- woke\n");
    expect(app.screen().page.blocks.map((block) => block.time)).toEqual(["07:30"]);
  });

  it("merges into its note after another app wrote there overnight", async () => {
    const app = await lateLineFailsToClose();
    app.failWrite(friday);
    await app.returnAt(`${saturday}T00:01:00`);
    const outside = `${breakfast}\n21:00\n- from the desktop\n`;
    app.vault.hooks.write(dailyPath(friday), outside);
    await app.returnAt(`${saturday}T07:30:00`);
    await app.retry();

    expect(app.vault.hooks.files()).toEqual({
      [dailyPath(friday)]: `${outside}\n23:58\n- late\n`,
    });
  });

  it("merges on the first Retry when another app writes while the page shows the new day", async () => {
    const app = await lateLineFailsToClose();
    app.failWrite(friday);
    await app.returnAt(`${saturday}T07:30:00`);
    const outside = `${breakfast}\n21:00\n- from the desktop\n`;
    app.vault.hooks.write(dailyPath(friday), outside);
    await app.retry();

    expect(app.vault.hooks.files()).toEqual({
      [dailyPath(friday)]: `${outside}\n23:58\n- late\n`,
    });
    expect(app.screen().writing.toast).toBeNull();
  });

  it("writes one copy when the failed write had landed", async () => {
    const app = await lateLineFailsToClose();
    app.failWrite(friday);
    await app.returnAt(`${saturday}T00:01:00`);
    app.vault.hooks.write(dailyPath(friday), late);
    await app.returnAt(`${saturday}T07:30:00`);
    await app.retry();

    expect(app.vault.hooks.files()).toEqual({ [dailyPath(friday)]: late });
    expect(app.screen().writing.toast).toBeNull();
  });

  it("makes its day's note again after another app deleted it", async () => {
    const app = await lateLineFailsToClose();
    app.failWrite(friday);
    await app.returnAt(`${saturday}T00:01:00`);
    app.vault.hooks.reset({});
    await app.returnAt(`${saturday}T07:30:00`);
    await app.retry();

    expect(app.vault.hooks.files()).toEqual({ [dailyPath(friday)]: "23:58\n- late\n" });
  });
});

describe("the toast of a line that waits", () => {
  const fridayWaits = `Couldn't save the line for Friday 25. write failed: ${friday}.md`;

  async function fridayLineWaits() {
    const app = await lateLineFailsToClose();
    app.failWrite(friday);
    await app.returnAt(`${saturday}T07:30:00`);
    expect(app.screen().writing.toast?.message).toBe(fridayWaits);
    return app;
  }

  it("stays while the new day's page opens a line and closes it untyped", async () => {
    const app = await fridayLineWaits();
    await app.open();
    expect(app.screen().writing.toast?.message).toBe(fridayWaits);
    await app.close();
    expect(app.screen().writing.toast?.message).toBe(fridayWaits);

    await app.step(() => app.screen().writing.startMention());
    await app.close();
    expect(app.screen().writing.toast?.message).toBe(fridayWaits);
  });

  it("stays when a line of the new day saves and the waiting one fails again", async () => {
    const app = await fridayLineWaits();
    await app.open();
    await app.type("woke");
    app.failWrite(friday);
    await app.close();

    expect(app.daily(saturday)).toBe("07:30\n- woke\n");
    await waitFor(() => expect(app.screen().writing.toast?.message).toBe(fridayWaits));
  });

  it("comes back the next day when a dismissed line still fails", async () => {
    const app = await fridayLineWaits();
    await app.step(() => app.screen().writing.toast?.dismiss());
    expect(app.screen().writing.toast).toBeNull();
    app.failWrite(friday);
    await app.returnAt("2026-12-27T07:30:00");
    expect(app.screen().writing.toast?.message).toBe(fridayWaits);
  });

  it("names every earlier day that waits", async () => {
    const app = await fridayLineWaits();
    await app.open();
    await app.type("woke");
    app.vault.hooks.failNext("create", `${saturday}.md`);
    await app.close();
    expect(app.screen().writing.toast?.message).toBe(
      `Couldn't save the line. create failed: ${saturday}.md A line for Friday 25 also waits.`,
    );

    await app.retry();
    await waitFor(() => expect(app.daily(friday)).toBe(late));
    await waitFor(() => expect(app.daily(saturday)).toBe("07:30\n- woke\n"));
    expect(app.screen().writing.toast).toBeNull();
  });
});

describe("several lines that wait", () => {
  it("all land once when a new line saves during a Retry that partly fails", async () => {
    const app = openScreen();
    await app.settled();
    await app.open();
    await app.type("one");
    app.failWrite(friday);
    await app.step(() => app.screen().writing.startMention());
    await app.type("two");
    app.failWrite(friday);
    app.failWrite(friday);
    await app.close();
    app.failWrite(friday);
    app.failWrite(friday);
    await app.returnAt(`${saturday}T07:30:00`);
    expect(app.daily(friday)).toBe(breakfast);

    app.vault.hooks.setLatency(10);
    app.failWrite(friday);
    act(() => app.screen().writing.toast?.retry());
    act(() => app.screen().writing.start());
    act(() => app.screen().writing.setText("woke"));
    await app.enter("woke\n");

    const lines = () => (app.daily(friday) ?? "").split("\n").filter((line) => line.startsWith("- ")).sort();
    await waitFor(() => expect(lines()).toEqual(["- breakfast", "- one", "- two"]));
    await waitFor(() => expect(app.screen().writing.toast).toBeNull());
    await app.settled();
    expect(lines()).toEqual(["- breakfast", "- one", "- two"]);
    expect(app.daily(saturday)).toBe("07:30\n- woke\n");
  });
});

describe("a new line typed and erased before midnight", () => {
  it("belongs to the new day once it is typed again", async () => {
    const app = openScreen();
    await app.settled();
    await app.open();
    await app.type("l");
    await app.type("");
    await app.returnAt(`${saturday}T07:30:00`);
    expect(app.screen().writing.day).toBe(saturday);
    await app.type("woke");
    await app.close();

    expect(app.vault.hooks.files()).toEqual({
      [dailyPath(friday)]: breakfast,
      [dailyPath(saturday)]: "07:30\n- woke\n",
    });
  });
});

describe("a write in flight as the day turns", () => {
  it("lands in the note it was typed on, and a close in the new day adds nothing", async () => {
    const app = openScreen();
    await app.settled();
    await app.open();
    await app.type("late");
    app.vault.hooks.setLatency(20);
    act(() => app.screen().writing.save("late\n"));
    await app.returnAt(`${saturday}T00:01:00`);
    await app.close();

    expect(app.vault.hooks.files()).toEqual({ [dailyPath(friday)]: late });
    expect(app.screen().writing.day).toBe(saturday);
  });

  it("keeps the keys typed while a close saves, and saves them to the same day", async () => {
    const app = openScreen();
    await app.settled();
    await app.open();
    await app.type("late");
    app.vault.hooks.setLatency(20);
    act(() => app.screen().writing.close());
    await app.type("late and more");
    await app.returnAt(`${saturday}T00:01:00`);
    expect(app.screen().writing.editor?.text).toBe("late and more");
    await app.close();

    expect(app.vault.hooks.files()).toEqual({
      [dailyPath(friday)]: `${breakfast}\n23:58\n- late and more\n`,
    });
    expect(app.screen().writing.day).toBe(saturday);
  });

  it("keeps the line for its own day when it fails after the turn", async () => {
    const app = openScreen();
    await app.settled();
    await app.open();
    await app.type("late");
    app.vault.hooks.setLatency(20);
    app.failWrite(friday);
    act(() => app.screen().writing.close());
    await app.returnAt(`${saturday}T00:01:00`);
    expect(app.screen().writing.toast?.message).toContain("Friday 25");
    expect(app.screen().writing.day).toBe(saturday);

    await app.retry();
    await waitFor(() => expect(app.vault.hooks.files()).toEqual({ [dailyPath(friday)]: late }));
  });
});

describe("a line typed on after its close failed", () => {
  it("keeps its field and its day when the day turns", async () => {
    const app = await lateLineFailsToClose();
    await app.type("late and more");
    await app.returnAt(`${saturday}T00:01:00`);

    expect(app.screen().writing.day).toBe(friday);
    expect(app.screen().writing.editor?.text).toBe("late and more");
    expect(app.vault.hooks.files()).toEqual({ [dailyPath(friday)]: breakfast });
  });

  it("keeps its field when the write fails under the new keys after midnight", async () => {
    const app = openScreen();
    await app.settled();
    await app.open();
    await app.type("late");
    await app.returnAt(`${saturday}T00:01:00`);
    app.vault.hooks.setLatency(20);
    app.failWrite(friday);
    act(() => app.screen().writing.close());
    await app.type("late and more");

    expect(app.screen().writing.toast).not.toBeNull();
    expect(app.screen().writing.editor?.text).toBe("late and more");
    expect(app.screen().writing.day).toBe(friday);
  });
});

describe("a day with no note yet", () => {
  it("creates the note of the day the line was typed on", async () => {
    const app = openScreen(null);
    await app.settled();
    await app.open();
    await app.type("late");
    app.vault.hooks.failNext("create", `${friday}.md`);
    await app.close();
    app.vault.hooks.failNext("create", `${friday}.md`);
    await app.returnAt(`${saturday}T00:01:00`);
    expect(app.vault.hooks.files()).toEqual({});
    await app.retry();

    expect(app.vault.hooks.files()).toEqual({ [dailyPath(friday)]: "23:58\n- late\n" });
  });
});

describe("a note that was made although its create reported an error", () => {
  async function createReportsAnError() {
    const app = openScreen(null);
    await app.settled();
    await app.open();
    await app.type("late");
    const create = app.vault.create;
    app.vault.create = async (...args) => {
      app.vault.create = create;
      await create(...args);
      throw new Error("the provider answered late");
    };
    await app.close();
    expect(app.screen().writing.toast).not.toBeNull();
    return app;
  }

  it("gets one copy of the line on Retry", async () => {
    const app = await createReportsAnError();
    await app.retry();
    expect(app.vault.hooks.files()).toEqual({ [dailyPath(friday)]: "23:58\n- late\n" });
    expect(app.screen().writing.toast).toBeNull();
  });

  it("loses the line when it is erased and closed after the day turns", async () => {
    const app = await createReportsAnError();
    await app.type("");
    await app.returnAt(`${saturday}T07:30:00`);
    expect(app.screen().writing.day).toBe(friday);
    await app.close();
    expect(app.daily(friday)).not.toContain("late");
    expect(app.daily(saturday)).toBeNull();
    expect(app.screen().writing.day).toBe(saturday);
  });

  it("gets one copy of the line when the day turns", async () => {
    const app = await createReportsAnError();
    await app.returnAt(`${saturday}T07:30:00`);
    expect(app.vault.hooks.files()).toEqual({ [dailyPath(friday)]: "23:58\n- late\n" });
    expect(app.screen().writing.toast).toBeNull();
  });
});

describe("an old line whose block was lost before midnight", () => {
  const block = "9:00\n- One\n- Two\n- Three\n";
  const rewritten = "9:00\n- One\n- 2\n- 3\n";

  async function lostLine(text: string) {
    const app = openScreen(block);
    await app.settled();
    await app.step(() => app.screen().writing.edit(app.screen().page.blocks, 0, 2));
    await app.type(text);
    app.vault.hooks.write(dailyPath(friday), rewritten);
    await app.returnAt(`${saturday}T00:01:00`);
    return app;
  }

  it("writes nothing when nothing was typed", async () => {
    const app = await lostLine("One\nTwo\nThree");
    await app.close();

    expect(app.vault.hooks.files()).toEqual({ [dailyPath(friday)]: rewritten });
    expect(app.screen().writing.toast).toBeNull();
  });

  it("appends typed text to its own day, and only on Retry", async () => {
    const app = await lostLine("One\nTwo\nThree\nTyped");
    await app.close();
    expect(app.vault.hooks.files()).toEqual({ [dailyPath(friday)]: rewritten });
    expect(app.screen().writing.toast?.message).toBe(
      "Your note for Friday 25 changed in another app. Retry saves this line to the new version.",
    );

    await app.open();
    await app.type("woke");
    await app.close();
    expect(app.vault.hooks.files()).toEqual({
      [dailyPath(friday)]: rewritten,
      [dailyPath(saturday)]: "00:01\n- woke\n",
    });

    await app.retry();
    expect(app.vault.hooks.files()).toEqual({
      [dailyPath(friday)]: `${rewritten}\n9:00\n- One\n- Two\n- Three\n- Typed\n`,
      [dailyPath(saturday)]: "00:01\n- woke\n",
    });
  });
});

describe("a clock that changes under a failed line", () => {
  const home = process.env.TZ;
  afterEach(() => {
    if (home == null) {
      delete process.env.TZ;
    } else {
      process.env.TZ = home;
    }
  });

  async function failedAt(zone: string, instant: string, day: string) {
    process.env.TZ = zone;
    vi.setSystemTime(new Date(instant));
    const app = openScreen(null);
    await app.settled();
    await app.open();
    await app.type("late");
    app.vault.hooks.failNext("create", `${day}.md`);
    await app.enter("late\n");
    expect(app.screen().writing.toast).not.toBeNull();
    return app;
  }

  it("keeps the day it was typed on after a flight back over midnight", async () => {
    const app = await failedAt("Pacific/Auckland", "2026-12-25T11:30:00Z", saturday);
    process.env.TZ = "Australia/Sydney";
    await app.returnAt("2026-12-25T12:30:00Z");
    await app.close();
    expect(app.vault.hooks.files()).toEqual({ [dailyPath(saturday)]: "00:30\n- late\n" });
    expect(app.screen().writing.day).toBe(friday);

    await app.open();
    await app.type("landed");
    await app.close();
    expect(app.daily(friday)).toBe("23:30\n- landed\n");
    expect(app.daily(saturday)).toBe("00:30\n- late\n");
  });

  it("keeps the day it was typed on when the clocks skip midnight", async () => {
    const app = await failedAt("Africa/Cairo", "2026-04-23T21:58:00Z", "2026-04-23");
    await app.returnAt("2026-04-23T22:01:00Z");
    await app.close();
    expect(app.vault.hooks.files()).toEqual({ [dailyPath("2026-04-23")]: "23:58\n- late\n" });

    await app.open();
    await app.type("early");
    await app.close();
    expect(app.daily("2026-04-24")).toBe("01:01\n- early\n");
  });

  it("keeps one day when the clocks go back at midnight", async () => {
    const app = await failedAt("Africa/Cairo", "2026-10-29T20:58:00Z", "2026-10-29");
    await app.returnAt("2026-10-29T21:01:00Z");
    expect(app.screen().writing.day).toBe("2026-10-29");
    await app.close();
    expect(app.vault.hooks.files()).toEqual({ [dailyPath("2026-10-29")]: "23:58\n- late\n" });
  });
});
