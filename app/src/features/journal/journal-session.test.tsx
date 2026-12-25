import * as React from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import {
  QueryClient,
  QueryClientProvider,
  useQuery,
} from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DoneLog } from "@/lib/journal/done";
import { journalPage } from "@/lib/journal/format";
import { journalKey } from "@/stores/journal/query";
import { JournalPaper } from "./components/journal-paper";
import { useJournalWriting } from "./hooks/use-journal-writing";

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
const none: DoneLog = { timed: [], dateOnly: [] };

function tick(name: string, time: string) {
  return { id: `content://vault/Dock/${name}.md`, name, time };
}

/**
 * The page the screen draws, on the real writing hook and the real
 * field. The note lives in the query cache, as it does in the app, so a
 * save redraws the page from the text it wrote.
 */
function Page({ text, done }: { text: string; done: DoneLog }) {
  const writing = useJournalWriting(day, () => false);
  const read = useQuery({
    queryKey: journalKey(spy.root, day),
    queryFn: () => text,
    staleTime: Infinity,
  });
  const page = React.useMemo(() => journalPage(day, read.data ?? text), [read.data, text]);
  const follow = writing.follow;
  React.useEffect(() => {
    follow(page.blocks);
  }, [follow, page.blocks]);
  return (
    <JournalPaper
      page={page}
      editor={writing.editor}
      session={writing.session}
      caret={writing.caret}
      clock={writing.clock}
      references={[]}
      done={done}
      onStart={writing.start}
      onEdit={writing.edit}
      onText={writing.setText}
      onReturn={writing.save}
      onReference={vi.fn()}
      onOpenTask={vi.fn()}
    />
  );
}

function mount(text: string, done: DoneLog) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  client.setQueryData(journalKey(spy.root, day), text);
  return render(
    <QueryClientProvider client={client}>
      <Page text={text} done={done} />
    </QueryClientProvider>,
  );
}

/**
 * What sits above the open line, top to bottom: the group, the rows,
 * the ticks and the blank rules. The line's own y is the sum of their
 * heights, so a list that holds still means the line does not move.
 */
function above(field: HTMLElement): string[] {
  const seen: string[] = [];
  const all = document.body.querySelectorAll("[data-testid]");
  for (const node of Array.from(all)) {
    if (node.contains(field) || field.contains(node)) {
      break;
    }
    const id = node.getAttribute("data-testid") ?? "";
    if (/^(journal-gap|journal-done|journal-line)/.test(id)) {
      seen.push(id);
    }
  }
  return seen;
}

/** A key typed into the field, as the platform reports it. */
function type(field: HTMLTextAreaElement, text: string) {
  fireEvent.change(field, { target: { value: field.value + text } });
}

async function landed() {
  await act(async () => {
    await Promise.resolve();
  });
}

async function typeAndReturn(note: string, done: DoneLog, clock: string) {
  vi.setSystemTime(new Date(`${day}T${clock}:00`));
  mount(note, done);
  fireEvent.click(screen.getByRole("button", { name: "Tap to write" }));
  const field = screen.getByLabelText("journal line") as HTMLTextAreaElement;
  const start = above(field);

  type(field, "Read");
  const typed = above(field);
  type(field, "\n");
  await landed();
  const afterReturn = above(field);
  type(field, "Cook");
  const typedAgain = above(field);
  type(field, "\n");
  await landed();
  const afterSecond = above(field);

  expect(screen.getByLabelText("journal line")).toBe(field);
  return { start, typed, afterReturn, typedAgain, afterSecond };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  spy.save.mockReset();
  spy.save.mockResolvedValue(undefined);
});

afterEach(() => {
  vi.useRealTimers();
});

describe("an open line holds the page above it still", () => {
  it("keeps the blank rule under a tick that ended the page", async () => {
    const run = await typeAndReturn(
      "8:05\n- Woke up early\n",
      { timed: [tick("Post the parcel", "13:00")], dateOnly: [] },
      "14:00",
    );
    expect(run.start).toEqual([
      expect.stringMatching(/^journal-line/),
      "journal-done:Post the parcel",
      "journal-gap",
    ]);
    expect(run.typed).toEqual(run.start);
    expect(run.afterReturn).toEqual(run.start);
    expect(run.typedAgain).toEqual(run.start);
    expect(run.afterSecond).toEqual(run.start);
  });

  it("keeps the line below every tick, as it opened", async () => {
    const run = await typeAndReturn(
      "9:00\n- One line\n",
      {
        timed: [
          tick("Water the fern", "18:08"),
          tick("Post the parcel", "21:30"),
        ],
        dateOnly: [],
      },
      "10:09",
    );
    expect(run.start).toEqual([
      expect.stringMatching(/^journal-line/),
      "journal-done:Water the fern",
      "journal-done:Post the parcel",
      "journal-gap",
    ]);
    expect(run.afterReturn).toEqual(run.start);
    expect(run.afterSecond).toEqual(run.start);
  });

  it("holds when the page ends on the group alone", async () => {
    const run = await typeAndReturn(
      "",
      { timed: [], dateOnly: [tick("Buy stamps", "")] },
      "09:00",
    );
    expect(run.start).toEqual([
      "journal-done-today",
      "journal-done:Buy stamps",
      "journal-gap",
    ]);
    expect(run.afterReturn).toEqual(run.start);
    expect(run.afterSecond).toEqual(run.start);
  });

  it("holds with no ticks at all", async () => {
    const run = await typeAndReturn(
      "8:05\n- Woke up early\n\n12:40\n- Ate oatmeal\n",
      none,
      "14:00",
    );
    expect(run.start).toHaveLength(2);
    expect(run.typed).toEqual(run.start);
    expect(run.afterReturn).toEqual(run.start);
    expect(run.typedAgain).toEqual(run.start);
    expect(run.afterSecond).toEqual(run.start);
  });

  it("settles into the real order once the line closes", async () => {
    mount("9:00\n- One line\n", {
      timed: [tick("Water the fern", "18:08")],
      dateOnly: [],
    });
    vi.setSystemTime(new Date(`${day}T10:09:00`));
    fireEvent.click(screen.getByRole("button", { name: "Tap to write" }));
    const field = screen.getByLabelText("journal line") as HTMLTextAreaElement;
    type(field, "Read");
    type(field, "\n");
    await landed();
    expect(
      above(screen.getByLabelText("journal line")).includes(
        "journal-done:Water the fern",
      ),
    ).toBe(true);

    fireEvent.blur(field);
    await landed();
    const order = Array.from(document.body.querySelectorAll("[data-testid]"))
      .map((node) => node.getAttribute("data-testid") ?? "")
      .filter((id) => /^journal-(done:|line)/.test(id));
    const tickAt = order.indexOf("journal-done:Water the fern");
    const lastLine = order
      .map((id) => id.startsWith("journal-line"))
      .lastIndexOf(true);
    expect(tickAt).toBeGreaterThan(lastLine);
  });
});

/**
 * The rows above the field, read by document order. A block's id holds
 * its place in the note, so the place is dropped to compare rows.
 */
function beforeField(field: HTMLElement): string[] {
  return Array.from(document.body.querySelectorAll("[data-testid]"))
    .filter(
      (node) =>
        !node.contains(field) &&
        !field.contains(node) &&
        (node.compareDocumentPosition(field) & Node.DOCUMENT_POSITION_FOLLOWING) !==
          0,
    )
    .map((node) => node.getAttribute("data-testid") ?? "")
    .filter((id) => /^(journal-gap|journal-done:|journal-line:)/.test(id))
    .map((id) => id.replace(/^(journal-line:[0-9a-f]+):\d+/, "$1"));
}

describe("another app writes while a line is open", () => {
  it("keeps the field on its block among two in one minute", async () => {
    const note = "8:05\n- a\n\n8:05\n- b\n";
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    client.setQueryData(journalKey(spy.root, day), note);
    render(
      <QueryClientProvider client={client}>
        <Page text={note} done={none} />
      </QueryClientProvider>,
    );
    fireEvent.click(screen.getByText("a", { exact: true }));
    const field = screen.getByLabelText("journal line") as HTMLTextAreaElement;

    // A block joins above, and the page reads the note again. The field
    // stays on the first block, which the layout keeps first.
    act(() => {
      client.setQueryData(
        journalKey(spy.root, day),
        "7:00\n- zero\n\n8:05\n- a\n\n8:05\n- b\n",
      );
    });
    await landed();
    // A save then places the session on the note's ordinal, which is
    // now one, the same minute as the block below it.
    type(field, "!");
    type(field, "\n");
    await landed();
    expect(beforeField(screen.getByLabelText("journal line"))).toEqual([]);
  });

  function openOn(note: string, line: string) {
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    client.setQueryData(journalKey(spy.root, day), note);
    render(
      <QueryClientProvider client={client}>
        <Page text={note} done={none} />
      </QueryClientProvider>,
    );
    fireEvent.click(screen.getByText(line, { exact: true }));
    const field = screen.getByLabelText("journal line") as HTMLTextAreaElement;
    const outside = async (text: string, shown: string) => {
      act(() => {
        client.setQueryData(journalKey(spy.root, day), text);
      });
      await waitFor(() => expect(screen.getByText(shown, { exact: true })).toBeTruthy());
    };
    return { field, outside };
  }

  it("follows its block through one outside edit per read", async () => {
    const { field, outside } = openOn("9:00\n- a\n", "a");
    await outside("9:00\n- a\n- c\n", "c");
    await outside("9:00\n- fresh\n\n9:00\n- a\n- c\n", "fresh");
    type(field, "\nb");
    type(field, "\n");
    await landed();

    expect(spy.save).toHaveBeenLastCalledWith(
      expect.objectContaining({ next: "9:00\n- fresh\n\n9:00\n- a\n- b\n- c\n" }),
    );
  });

  it("never writes into another block when one read brings two outside edits", async () => {
    const { field, outside } = openOn("9:00\n- a\n", "a");
    await outside("9:00\n- fresh\n\n9:00\n- a\n- c\n", "fresh");
    type(field, "\nb");
    type(field, "\n");
    await landed();

    const { next } = spy.save.mock.calls.at(-1)![0] as { next: string };

    expect(next.startsWith("9:00\n- fresh\n\n9:00\n- a\n- c\n")).toBe(true);
    expect(next.slice("9:00\n- fresh\n\n9:00\n- a\n- c\n".length)).toContain("- b");
  });

  it("keeps an open old line where it is when a block joins above", async () => {
    const note = "8:00\n- One\n\n9:00\n- Two\n";
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    client.setQueryData(journalKey(spy.root, day), note);
    render(
      <QueryClientProvider client={client}>
        <Page text={note} done={none} />
      </QueryClientProvider>,
    );
    fireEvent.click(screen.getByText("Two"));
    const field = screen.getByLabelText("journal line");
    const start = beforeField(field);

    // Obsidian adds a block above, and the page reads the note again.
    act(() => {
      client.setQueryData(
        journalKey(spy.root, day),
        "7:00\n- Zero\n\n8:00\n- One\n\n9:00\n- Two\n",
      );
    });
    await landed();
    expect(beforeField(screen.getByLabelText("journal line"))).toEqual(start);
  });
});
