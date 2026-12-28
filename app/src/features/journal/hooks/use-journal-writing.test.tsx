import * as React from "react";
import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { parseDailyNote, timeLine } from "@/lib/journal/format";
import { NoteChangedError } from "@/lib/vault/notes";
import { journalKey } from "@/stores/journal/query";
import { targetIn } from "@/testing/block-address";
import { useJournalWriting } from "@/testing/journal-writing";

const spy = vi.hoisted(() => ({
  save: vi.fn<(vars: unknown) => Promise<void>>(),
  root: "memory://vault",
}));

vi.mock("@/lib/vault/vault-provider", () => ({
  useVault: () => ({ adapter: {}, root: spy.root, booted: true }),
}));

vi.mock("@/stores/journal/mutations/use-save-journal", () => ({
  useSaveJournal: () => spy.save,
}));

const day = "2026-10-26";
const now = () => timeLine(new Date());
const note = "8:05\n- Woke up early\n- Coffee\n";

function setup(text = note, isFood: (name: string) => boolean = () => false) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const key = journalKey(spy.root, day);
  client.setQueryData(key, text);
  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  const view = renderHook(() => useJournalWriting(day, isFood), { wrapper });
  const read = () => client.getQueryData<string>(key);
  return { client, key, read, ...view };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(`${day}T09:30:20`));
  spy.save.mockReset();
  spy.save.mockResolvedValue(undefined);
});

afterEach(() => {
  vi.useRealTimers();
});

describe("useJournalWriting", () => {
  it("puts a new line in the cache and saves it", async () => {
    const { result, read } = setup();
    act(() => result.current.start());
    act(() => result.current.setText("one"));
    expect(result.current.editor?.target).toEqual({ kind: "new", time: now() });
    await act(async () => {
      result.current.save("one");
    });

    expect(spy.save).toHaveBeenCalledTimes(1);
    const vars = spy.save.mock.calls[0][0] as {
      base: string;
      next: string;
      edit: { kind: string };
    };
    expect(vars.base).toBe(note);
    expect(vars.next).toBe(`${note}\n${now()}\n- one\n`);
    expect(vars.edit.kind).toBe("append");
    expect(read()).toBe(`${note}\n${now()}\n- one\n`);
    expect(result.current.editor?.target).toEqual(
      targetIn(`${note}\n${now()}\n- one\n`, 1),
    );
  });

  it("keeps two lines typed in one minute in the order typed", async () => {
    const { result, read } = setup();
    act(() => result.current.start());
    act(() => result.current.setText("first"));
    await act(async () => {
      result.current.save("first");
    });
    act(() => result.current.close());

    act(() => result.current.start());
    act(() => result.current.setText("second"));
    await act(async () => {
      result.current.save("second");
    });

    expect(read()).toBe(
      `${note}\n${now()}\n- first\n\n${now()}\n- second\n`,
    );
  });

  it("opens Add with @, keeps the clock live and writes nothing", async () => {
    const { result, read } = setup();
    act(() => result.current.startMention());
    expect(result.current.editor?.text).toBe("@");
    expect(result.current.editor?.target).toEqual({ kind: "new", time: null });
    expect(result.current.caret).toBe(1);

    act(() => result.current.close());
    expect(spy.save).not.toHaveBeenCalled();
    expect(read()).toBe(note);
    expect(result.current.editor).toBeNull();
  });

  it("fixes the time on the first letter after Add's @", () => {
    const { result } = setup();
    act(() => result.current.startMention());
    act(() => result.current.setText("@"));
    expect(result.current.editor?.target).toEqual({ kind: "new", time: null });
    act(() => result.current.setText("@o"));
    expect(result.current.editor?.target).toEqual({ kind: "new", time: now() });
  });

  it("tags a line that links a food reference on save", async () => {
    const isFood = (name: string) => name === "oatmeal";
    const { result, read } = setup(note, isFood);
    act(() => result.current.startMention());
    act(() => result.current.setText("[[oatmeal]] with milk"));
    await act(async () => {
      result.current.save("[[oatmeal]] with milk");
    });

    expect(read()).toContain("- [[oatmeal]] with milk #food");
  });

  it("writes nothing for a tap that typed nothing", async () => {
    const { result } = setup();
    act(() => result.current.start());
    act(() => result.current.close());
    expect(spy.save).not.toHaveBeenCalled();
    expect(result.current.editor).toBeNull();
  });

  it("saves an old block and retargets its own edit", async () => {
    const { result, read } = setup();
    act(() => result.current.edit(parseDailyNote(note), 0, 1));
    expect(result.current.editor?.text).toBe("Woke up early\nCoffee");
    expect(result.current.caret).toBe("Woke up early\nCoffee".length);

    act(() => result.current.setText("Woke up early\nCoffee\nRead"));
    await act(async () => {
      result.current.save("Woke up early\nCoffee\nRead");
    });
    expect(read()).toBe("8:05\n- Woke up early\n- Coffee\n- Read\n");
  });

  it("keeps the text and the field when a save fails", async () => {
    spy.save.mockRejectedValueOnce(new Error("disk full"));
    const { result, read, client, key } = setup();
    act(() => result.current.start());
    act(() => result.current.setText("kept"));
    await act(async () => {
      result.current.save("kept");
    });

    await waitFor(() => expect(result.current.toast).not.toBeNull());
    expect(result.current.toast?.message).toContain("Couldn't save the line.");
    expect(result.current.editor?.text).toBe("kept");
    // The cache holds the planned line until the write settles, and the
    // write's own rollback lives in the save hook.
    expect(read()).toBe(`${note}\n${now()}\n- kept\n`);
    client.setQueryData(key, note);

    await act(async () => {
      result.current.toast?.retry();
    });
    expect(spy.save).toHaveBeenCalledTimes(2);
    expect(read()).toBe(`${note}\n${now()}\n- kept\n`);
  });

  it("keeps a line Obsidian wrote when the session saves twice", async () => {
    const outside = "8:05\n- Woke up early\n- Wrote this in Obsidian\n";
    const { result, read, client, key } = setup("8:05\n- Woke up early\n");
    act(() => result.current.edit(parseDailyNote("8:05\n- Woke up early\n"), 0, 0));
    act(() => result.current.setText("Woke up early\nCoffee"));

    // The note gained a line before the save landed.
    client.setQueryData(key, outside);
    await act(async () => {
      result.current.save("Woke up early\nCoffee");
    });
    expect(read()).toBe(
      "8:05\n- Woke up early\n- Coffee\n- Wrote this in Obsidian\n",
    );
    // The field holds the session's lines only. The next save of the
    // same text leaves the other app's line alone.
    expect(result.current.editor?.text).toBe("Woke up early\nCoffee");

    await act(async () => {
      result.current.save("Woke up early\nCoffee");
    });
    expect(read()).toBe(
      "8:05\n- Woke up early\n- Coffee\n- Wrote this in Obsidian\n",
    );
    expect(spy.save).toHaveBeenCalledTimes(1);
  });

  it("clears the failure once a later save lands", async () => {
    spy.save.mockRejectedValueOnce(new Error("disk full"));
    const { result } = setup();
    act(() => result.current.start());
    act(() => result.current.setText("kept"));
    await act(async () => {
      result.current.save("kept");
    });
    await waitFor(() => expect(result.current.toast).not.toBeNull());

    // Return again: the retry lands, so the failure is no longer true.
    await act(async () => {
      result.current.save("kept");
    });
    await waitFor(() => expect(result.current.toast).toBeNull());
  });

  it("writes one copy when the page closes before it redraws a Return", async () => {
    const { result, read } = setup();
    act(() => result.current.start());
    act(() => result.current.setText("one"));
    await act(async () => {
      result.current.save("one\n");
      result.current.close();
    });

    expect(read()).toBe(`${note}\n${now()}\n- one\n`);
  });

  it("writes one copy when a tap switches blocks before the page redraws", async () => {
    const { result, read } = setup();
    act(() => result.current.start());
    act(() => result.current.setText("one"));
    await act(async () => {
      result.current.save("one\n");
      result.current.edit(parseDailyNote(note), 0, 0);
    });

    expect(read()).toBe(`${note}\n${now()}\n- one\n`);
  });

  it("saves the newest key when the page closes before it redraws", async () => {
    const { result, read } = setup();
    act(() => result.current.start());
    await act(async () => {
      result.current.setText("one");
      result.current.close();
    });

    expect(read()).toBe(`${note}\n${now()}\n- one\n`);
  });

  it("retries into its block after Obsidian added a line to it", async () => {
    const outside = "8:05\n- Woke up early\n- Wrote this in Obsidian\n- Coffee\n";
    spy.save.mockRejectedValueOnce(new NoteChangedError(day));
    const { result, read, client, key } = setup();
    act(() => result.current.edit(parseDailyNote(note), 0, 1));
    act(() => result.current.setText("Woke up early\nCoffee today"));
    await act(async () => {
      result.current.save("Woke up early\nCoffee today");
    });
    await waitFor(() => expect(result.current.toast).not.toBeNull());

    client.setQueryData(key, outside);
    await act(async () => {
      result.current.toast?.retry();
    });

    expect(read()).toBe("8:05\n- Woke up early\n- Wrote this in Obsidian\n- Coffee today\n");
  });

  it("writes one copy when a retry finds its line under another block", async () => {
    spy.save.mockRejectedValueOnce(new Error("timed out"));
    const { result, read, client, key } = setup();
    act(() => result.current.start());
    act(() => result.current.setText("kept"));
    await act(async () => {
      result.current.save("kept");
    });
    await waitFor(() => expect(result.current.toast).not.toBeNull());

    // The write did land. The page reads the note again, and another
    // line in the same minute now ends it.
    const landed = `${note}\n${now()}\n- kept\n\n${now()}\n- other\n`;
    client.setQueryData(key, note);
    client.setQueryData(key, landed);
    await act(async () => {
      result.current.toast?.retry();
    });

    expect(read()).toBe(landed);
  });

  it("retries a failed line on its own, never on another line's block", async () => {
    spy.save.mockRejectedValueOnce(new Error("disk full"));
    const before = `${now()}\n- before\n`;
    const { result, read, client, key } = setup(before);
    act(() => result.current.start());
    act(() => result.current.setText("kept"));
    await act(async () => {
      result.current.save("kept");
    });
    await waitFor(() => expect(result.current.toast).not.toBeNull());

    // The save hook put the note back, so the line is not in it.
    client.setQueryData(key, before);
    await act(async () => {
      result.current.toast?.retry();
    });

    expect(read()).toBe(`${before}\n${now()}\n- kept\n`);
  });

  it("closes a landed retry without writing the line again", async () => {
    spy.save.mockRejectedValueOnce(new Error("timed out"));
    const { result, read, client, key } = setup();
    act(() => result.current.start());
    act(() => result.current.setText("kept"));
    await act(async () => {
      result.current.save("kept");
    });
    await waitFor(() => expect(result.current.toast).not.toBeNull());

    // The write landed, and another line now ends the note.
    const landed = `${note}\n${now()}\n- kept\n\n${now()}\n- other\n`;
    client.setQueryData(key, landed);
    await act(async () => {
      result.current.toast?.retry();
    });
    expect(read()).toBe(landed);

    // The keyboard going down after the retry writes nothing new.
    await act(async () => {
      result.current.close();
    });
    expect(read()).toBe(landed);
    expect(spy.save).toHaveBeenCalledTimes(1);
  });

  it("keeps a line for the retry when a tap lands during its failed save", async () => {
    spy.save.mockRejectedValueOnce(new Error("disk full"));
    const { result, read, client, key } = setup();
    act(() => result.current.start());
    act(() => result.current.setText("kept"));
    await act(async () => {
      result.current.save("kept");
      result.current.edit(parseDailyNote(note), 0, 0);
    });
    await waitFor(() => expect(result.current.toast).not.toBeNull());
    expect(result.current.editor?.text).toBe("Woke up early\nCoffee");

    client.setQueryData(key, note);
    await act(async () => {
      result.current.toast?.retry();
    });

    expect(read()).toBe(`${note}\n${now()}\n- kept\n`);
    expect(result.current.editor?.text).toBe("Woke up early\nCoffee");
  });

  it("keeps a line for the retry when a tap follows its failed save", async () => {
    spy.save.mockRejectedValueOnce(new Error("disk full"));
    const { result, read, client, key } = setup();
    act(() => result.current.start());
    act(() => result.current.setText("kept"));
    await act(async () => {
      result.current.save("kept");
    });
    await waitFor(() => expect(result.current.toast).not.toBeNull());
    client.setQueryData(key, note);

    spy.save.mockRejectedValueOnce(new Error("disk full"));
    await act(async () => {
      result.current.edit(parseDailyNote(note), 0, 0);
    });
    await waitFor(() => expect(result.current.toast).not.toBeNull());
    client.setQueryData(key, note);
    await act(async () => {
      result.current.toast?.retry();
    });

    expect(read()).toBe(`${note}\n${now()}\n- kept\n`);
  });

  it("saves a line a tap left behind once a later save lands", async () => {
    spy.save.mockRejectedValueOnce(new Error("disk full"));
    const { result, read, client, key } = setup();
    act(() => result.current.start());
    act(() => result.current.setText("kept"));
    await act(async () => {
      result.current.save("kept");
      result.current.edit(parseDailyNote(note), 0, 1);
    });
    await waitFor(() => expect(result.current.toast).not.toBeNull());
    client.setQueryData(key, note);

    act(() => result.current.setText("Woke up early\nCoffee\nmore"));
    await act(async () => {
      result.current.save("Woke up early\nCoffee\nmore");
    });
    await waitFor(() => expect(read()).toContain("- kept\n"));
    expect(read()).toContain("- more\n");
  });

  it("keeps a typed line when a read lands under its failed save", async () => {
    let reject: (error: Error) => void = () => {};
    spy.save.mockImplementationOnce(
      () =>
        new Promise<void>((_, no) => {
          reject = no;
        }),
    );
    const { result, read, client, key } = setup();
    act(() => result.current.edit(parseDailyNote(note), 0, 1));
    act(() => result.current.setText("Woke up early\nCoffee\nTea"));
    await act(async () => {
      result.current.save("Woke up early\nCoffee\nTea\n");
    });

    client.setQueryData(key, note);
    act(() => result.current.follow(parseDailyNote(note)));
    expect(result.current.editor?.text).toBe("Woke up early\nCoffee\nTea\n");
    await act(async () => {
      reject(new NoteChangedError(day));
    });
    await waitFor(() => expect(result.current.toast).not.toBeNull());
    act(() => result.current.follow(parseDailyNote(note)));
    expect(result.current.editor?.text).toBe("Woke up early\nCoffee\nTea\n");

    client.setQueryData(key, note);
    await act(async () => {
      result.current.toast?.retry();
    });
    expect(read()).toContain("- Tea\n");
  });

  it("drops a line another app deleted from a field that changed nothing", () => {
    const { result } = setup();
    act(() => result.current.edit(parseDailyNote(note), 0, 0));
    act(() =>
      result.current.follow(parseDailyNote("8:05\n- Woke up early\n")),
    );
    expect(result.current.editor?.text).toBe("Woke up early");
  });

  it("does not close a field whose save failed", async () => {
    spy.save.mockRejectedValueOnce(new Error("disk full"));
    const { result } = setup();
    act(() => result.current.start());
    act(() => result.current.setText("kept"));
    await act(async () => {
      result.current.close();
    });
    await waitFor(() => expect(result.current.toast).not.toBeNull());
    expect(result.current.editor?.text).toBe("kept");
  });
});
