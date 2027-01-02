import * as React from "react";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { journalPage } from "@/lib/journal/format";
import { openNew } from "@/lib/journal/writing";
import { targetIn } from "@/testing/block-address";
import { JournalPaper } from "./journal-paper";

type JournalPaperProps = React.ComponentProps<typeof JournalPaper>;

const note = "8:05\n- Woke up early\n- Coffee\n\n12:40\n- Ate: [[oatmeal]] #food\n";

function page(text = note) {
  return journalPage("2026-10-26", text);
}

function paperProps(editor: JournalPaperProps["editor"]) {
  return {
    page: page(),
    editor,
    session: 1,
    caret: null,
    clock: "09:00",
    references: [],
    done: { timed: [], dateOnly: [] },
    inView: true,
    onFold: vi.fn(),
    onStart: vi.fn(),
    onEdit: vi.fn(),
    onText: vi.fn(),
    onReturn: vi.fn(),
    onBlur: vi.fn(),
    onReference: vi.fn(),
    onOpenTask: vi.fn(),
  };
}

function paper(overrides: Partial<React.ComponentProps<typeof JournalPaper>> = {}) {
  const onEdit = vi.fn<JournalPaperProps["onEdit"]>();
  const props = {
    page: page(),
    editor: null,
    session: 0,
    caret: null,
    clock: "09:00",
    references: [],
    done: { timed: [], dateOnly: [] },
    inView: true,
    onFold: vi.fn(),
    onStart: vi.fn(),
    onEdit,
    onText: vi.fn(),
    onReturn: vi.fn(),
    onBlur: vi.fn(),
    onReference: vi.fn(),
    onOpenTask: vi.fn(),
    ...overrides,
  };
  return { props: { ...props, onEdit }, onEdit, ...render(<JournalPaper {...props} />) };
}

describe("JournalPaper", () => {
  it("hints at the first blank rule on a page with no session", () => {
    paper();
    expect(screen.getByText("Tap to write")).toBeTruthy();
    expect(screen.queryByText("Nothing written yet today.")).toBeNull();
  });

  it("starts a session from a tap on the blank rules", () => {
    const { props } = paper();
    fireEvent.click(screen.getByRole("button", { name: "Tap to write" }));
    expect(props.onStart).toHaveBeenCalledTimes(1);
  });

  it("opens the block a row belongs to, at that line", () => {
    const { onEdit } = paper();
    fireEvent.click(screen.getByText("Coffee"));
    expect(onEdit).toHaveBeenCalledTimes(1);
    const [blocks, ordinal, line] = onEdit.mock.calls[0];
    expect(blocks[ordinal].time).toBe("8:05");
    expect(ordinal).toBe(0);
    expect(line).toBe(1);
  });

  it("draws the session in place of its block, with its time", () => {
    paper({
      editor: { ...openNew("09:00"), text: "one" },
    });
    const field = screen.getByLabelText("journal line");
    expect((field as HTMLTextAreaElement).value).toBe("one");
    expect(screen.getByText("09:00")).toBeTruthy();
    expect(screen.queryByText("Tap to write")).toBeNull();
  });

  it("draws a new block's live clock until the first keystroke", () => {
    const { rerender } = paper({
      editor: { ...openNew(), text: "" },
      clock: "09:41",
    });
    expect(screen.getByText("09:41")).toBeTruthy();

    rerender(
      <JournalPaper
        page={page()}
        editor={{ ...openNew(), text: "" }}
        session={0}
        caret={null}
        clock="09:42"
        references={[]}
        done={{ timed: [], dateOnly: [] }}
        inView
        onFold={vi.fn()}
        onStart={vi.fn()}
        onEdit={vi.fn()}
        onText={vi.fn()}
        onReturn={vi.fn()}
        onBlur={vi.fn()}
        onReference={vi.fn()}
        onOpenTask={vi.fn()}
      />,
    );
    expect(screen.getByText("09:42")).toBeTruthy();
  });

  it("saves the text a Return produced", () => {
    const { props } = paper({ editor: { ...openNew("09:00"), text: "one" } });
    const field = screen.getByLabelText("journal line");
    fireEvent.change(field, { target: { value: "one\ntwo" } });
    expect(props.onText).toHaveBeenCalledWith("one\ntwo");
    expect(props.onReturn).toHaveBeenCalledWith("one\ntwo");
  });

  it("shows a line another app wrote as a row beside the field", () => {
    const outside = "8:05\n- Woke up early\n- Bought stamps\n- Coffee\n";
    const editor = {
      id: 1,
      target: targetIn("8:05\n- Woke up early\n- Coffee\n", 0),
      text: "Woke up early\nCoffee",
      base: ["Woke up early", "Coffee"],
      attempt: null,
    };
    const { onEdit } = paper({ page: page(outside), editor });
    const field = screen.getByLabelText("journal line") as HTMLTextAreaElement;
    // The field holds the session's lines only.
    expect(field.value).toBe("Woke up early\nCoffee");
    // The other app's line shows as a row after the field.
    const row = screen.getByText("Bought stamps");
    expect(
      field.compareDocumentPosition(row) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    // A tap on it opens the block, as a tap on any old line does.
    fireEvent.click(row);
    expect(onEdit).toHaveBeenCalledTimes(1);
    const [blocks, ordinal, line] = onEdit.mock.calls[0];
    expect(blocks[ordinal].time).toBe("8:05");
    expect(ordinal).toBe(0);
    expect(line).toBe(1);
  });

  it("shows no row for a block another app reordered", () => {
    const outside = "8:05\n- Coffee\n- Woke up early\n";
    const editor = {
      id: 1,
      target: targetIn("8:05\n- Woke up early\n- Coffee\n", 0),
      text: "Woke up early\nCoffee",
      base: ["Woke up early", "Coffee"],
      attempt: null,
    };
    paper({ page: page(outside), editor });
    // The field holds both lines, so neither shows again as a row.
    expect(screen.queryByText("Coffee")).toBeNull();
    expect(screen.queryByText("Woke up early")).toBeNull();
  });

  it("edits a block in place with its bullets", () => {
    const { props } = paper({
      editor: {
        id: 1,
        target: targetIn(note, 0),
        text: "Woke up early\nCoffee",
        base: ["Woke up early", "Coffee"],
        attempt: null,
      },
    });
    const field = screen.getByLabelText("journal line");
    expect((field as HTMLTextAreaElement).value).toBe("Woke up early\nCoffee");
    expect(props.onEdit).not.toHaveBeenCalled();
    // The block's rows are gone while its field is open.
    expect(screen.queryByText("Coffee")).toBeNull();
  });

  it("keeps one field mounted when a tap moves it to another line", () => {
    const onText = vi.fn();
    const editor = {
      id: 1,
      target: targetIn(note, 0),
      text: "Woke up early\nCoffee",
      base: ["Woke up early", "Coffee"],
      attempt: null,
    };
    const { rerender } = paper({ editor, session: 1, onText });
    const field = screen.getByLabelText("journal line") as HTMLTextAreaElement;
    expect(field.value).toBe("Woke up early\nCoffee");

    // A tap on the block below moves the field to it. The same input
    // must stay, because a remount drops the keyboard and the keys
    // typed before the new one takes focus.
    rerender(
      <JournalPaper
        {...paperProps(editor)}
        editor={{
          ...editor,
          target: targetIn(note, 1),
          text: "Ate: [[oatmeal]] #food",
        }}
      />,
    );
    const moved = screen.getByLabelText("journal line") as HTMLTextAreaElement;
    expect(moved).toBe(field);
    expect(moved.value).toBe("Ate: [[oatmeal]] #food");
  });

  it("draws a tick between the blocks around its time", () => {
    paper({
      done: {
        timed: [{ id: "row-1", name: "Water the fern", time: "09:00" }],
        dateOnly: [],
      },
    });
    const tick = screen.getByTestId("journal-done:Water the fern");
    const later = screen.getByText("12:40");
    expect(screen.getByText("09:00")).toBeTruthy();
    expect(
      tick.compareDocumentPosition(later) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("puts a date-only tick in the group under the day's title", () => {
    paper({
      done: {
        timed: [],
        dateOnly: [{ id: "row-2", name: "Buy stamps", time: null }],
      },
    });
    const group = screen.getByTestId("journal-done-today");
    expect(group.textContent).toContain("Done today");
    expect(group.textContent).toContain("Buy stamps");
    const first = screen.getByText("Coffee");
    expect(
      group.compareDocumentPosition(first) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("opens the task editor from a tick, and never edits the page", () => {
    const onOpenTask = vi.fn();
    const { onEdit } = paper({
      done: {
        timed: [{ id: "row-1", name: "Water the fern", time: "09:00" }],
        dateOnly: [],
      },
      onOpenTask,
    });
    fireEvent.click(screen.getByRole("button", { name: "09:00 Water the fern, done" }));
    expect(onOpenTask).toHaveBeenCalledWith("row-1");
    expect(onEdit).not.toHaveBeenCalled();
  });

  it("keeps the field on its block when a tick sits between blocks", () => {
    const editor = {
      id: 1,
      target: targetIn(note, 1),
      text: "Ate: [[oatmeal]] #food",
      base: ["Ate: [[oatmeal]] #food"],
      attempt: null,
    };
    const { onEdit } = paper({
      editor,
      done: {
        timed: [{ id: "row-1", name: "Water the fern", time: "09:00" }],
        dateOnly: [],
      },
    });
    const field = screen.getByLabelText("journal line") as HTMLTextAreaElement;
    expect(field.value).toBe("Ate: [[oatmeal]] #food");
    fireEvent.click(screen.getByText("Coffee"));
    expect(onEdit.mock.calls[0][1]).toBe(0);
  });

  it("holds the log still while a field is open, then takes it", () => {
    const editor = {
      id: 1,
      target: targetIn(note, 1),
      text: "Ate: [[oatmeal]] #food",
      base: ["Ate: [[oatmeal]] #food"],
      attempt: null,
    };
    const late = {
      timed: [{ id: "row-1", name: "Water the fern", time: "09:00" }],
      dateOnly: [{ id: "row-2", name: "Buy stamps", time: null }],
    };
    const { rerender } = paper({ editor });
    rerender(<JournalPaper {...paperProps(editor)} done={late} />);
    expect(screen.queryByTestId("journal-done:Water the fern")).toBeNull();
    expect(screen.queryByTestId("journal-done-today")).toBeNull();

    rerender(<JournalPaper {...paperProps(null)} done={late} />);
    expect(screen.getByTestId("journal-done:Water the fern")).toBeTruthy();
    expect(screen.getByTestId("journal-done-today")).toBeTruthy();
  });

  it("keeps a row that was on the page when the field opened", () => {
    const editor = {
      id: 1,
      target: targetIn(note, 1),
      text: "Ate: [[oatmeal]] #food",
      base: ["Ate: [[oatmeal]] #food"],
      attempt: null,
    };
    const one = {
      timed: [{ id: "row-1", name: "Water the fern", time: "09:00" }],
      dateOnly: [],
    };
    const { rerender } = paper({ done: one });
    rerender(<JournalPaper {...paperProps(editor)} done={one} />);
    rerender(
      <JournalPaper {...paperProps(editor)} done={{ timed: [], dateOnly: [] }} />,
    );
    expect(screen.getByTestId("journal-done:Water the fern")).toBeTruthy();
  });

  describe("a run of quick ticks", () => {
    const quick = (count: number) =>
      Array.from({ length: count }, (_, index) => ({
        id: `row-${index}`,
        name: `Step ${index}`,
        time: `09:0${index}`,
      }));
    const dated = (count: number) =>
      quick(count).map((row) => ({ ...row, id: `dated-${row.id}`, time: null }));
    const show = (timed: number, dateOnly = 0) => ({
      done: { timed: quick(timed), dateOnly: dated(dateOnly) },
    });
    const line = (name: string) => screen.getByRole("button", { name });
    const rows = () => screen.queryAllByTestId(/^journal-done:/).length;

    it("reads as one closed line that says how many and by when", () => {
      paper(show(4));
      expect(line("09:00, 4 done by 09:03").getAttribute("aria-expanded")).toBe("false");
      expect(rows()).toBe(0);
    });

    it("opens under the same button, and closes on another tap", () => {
      paper(show(4));
      const button = line("09:00, 4 done by 09:03");
      button.focus();
      fireEvent.click(button);
      expect(rows()).toBe(4);
      expect(line("09:00, 4 done by 09:03")).toBe(button);
      expect(button.getAttribute("aria-expanded")).toBe("true");
      expect(document.activeElement).toBe(button);
      fireEvent.click(button);
      expect(rows()).toBe(0);
    });

    it("opens a task from a row of an open run", () => {
      const { props } = paper(show(4));
      fireEvent.click(line("09:00, 4 done by 09:03"));
      fireEvent.click(screen.getByRole("button", { name: "09:02 Step 2, done" }));
      expect(props.onOpenTask).toHaveBeenCalledWith("row-2");
    });

    it("stays open through an untick below 4 and a new tick", () => {
      const { rerender } = paper(show(4));
      fireEvent.click(line("09:00, 4 done by 09:03"));
      rerender(<JournalPaper {...paperProps(null)} {...show(3)} />);
      expect(line("09:00, 3 done by 09:02").getAttribute("aria-expanded")).toBe("true");
      expect(rows()).toBe(3);
      rerender(<JournalPaper {...paperProps(null)} {...show(6)} />);
      expect(line("09:00, 6 done by 09:05").getAttribute("aria-expanded")).toBe("true");
      expect(rows()).toBe(6);
    });

    it("folds again once the reader leaves the screen", () => {
      const { rerender } = paper(show(5));
      fireEvent.click(line("09:00, 5 done by 09:04"));
      rerender(<JournalPaper {...paperProps(null)} {...show(5)} inView={false} />);
      rerender(<JournalPaper {...paperProps(null)} {...show(5)} />);
      expect(rows()).toBe(0);
    });

    it("keeps the rows the reader sees when a fourth tick arrives, and folds them on the next visit", () => {
      const { rerender } = paper(show(3, 3));
      const seen = screen.getAllByTestId(/^journal-done:/);
      const row = screen.getByRole("button", { name: "09:01 Step 1, done" });
      row.focus();
      rerender(<JournalPaper {...paperProps(null)} {...show(4, 4)} />);
      expect(rows()).toBe(8);
      expect(screen.getAllByTestId(/^journal-done:/)).toEqual(expect.arrayContaining(seen));
      expect(document.activeElement).toBe(row);
      expect(screen.getByRole("heading", { name: "Done today" })).toBeTruthy();
      rerender(<JournalPaper {...paperProps(null)} {...show(4, 4)} inView={false} />);
      rerender(<JournalPaper {...paperProps(null)} {...show(4, 4)} />);
      expect(rows()).toBe(0);
      expect(line("09:00, 4 done by 09:03")).toBeTruthy();
      expect(line("Done today 4 tasks")).toBeTruthy();
    });

    it("stays folded while a line is open beside it", () => {
      const { rerender } = paper(show(4));
      rerender(<JournalPaper {...paperProps(openNew("10:00"))} {...show(4)} />);
      expect(screen.getByLabelText("journal line")).toBeTruthy();
      expect(line("09:00, 4 done by 09:03").getAttribute("aria-expanded")).toBe("false");
    });

    const at = (...times: string[]) => ({
      done: {
        timed: times.map((time) => ({ id: `row-${time}`, name: `Task ${time}`, time })),
        dateOnly: [],
      },
    });
    const draw = (
      rerender: ReturnType<typeof paper>["rerender"],
      overrides: Partial<JournalPaperProps>,
    ) => rerender(<JournalPaper {...paperProps(null)} page={page("")} {...overrides} />);
    const shown = () =>
      screen
        .queryAllByTestId(/^journal-done:/)
        .map((row) => row.getAttribute("data-testid")?.slice("journal-done:Task ".length));

    it("keeps ticks that joined after the tap open through an untick", () => {
      const first = ["20:00", "20:10", "20:20", "20:40"];
      const joined = ["21:00", "21:05", "21:10", "21:15"];
      const { rerender } = paper({ page: page(""), ...at(...first) });
      fireEvent.click(line("20:00, 4 done by 20:40"));
      draw(rerender, at(...first, ...joined));
      draw(rerender, at(...first.slice(0, 3), ...joined));
      expect(shown()).toEqual([...first.slice(0, 3), ...joined]);
      expect(line("20:00, 7 done by 21:15")).toBeTruthy();
    });

    it("keeps both parts open when a synced line splits ticks that joined after the tap", () => {
      const first = ["20:00", "20:10", "20:20", "20:25"];
      const joined = ["20:35", "20:40", "20:45", "20:50"];
      const { rerender } = paper({ page: page(""), ...at(...first) });
      fireEvent.click(line("20:00, 4 done by 20:25"));
      draw(rerender, at(...first, ...joined));
      draw(rerender, { page: page("20:30\n- Tea\n"), ...at(...first, ...joined) });
      expect(shown()).toEqual([...first, ...joined]);
    });

    it("keeps keyboard focus on an untouched line when an earlier tick syncs in", () => {
      const times = ["20:00", "20:10", "20:20", "20:25"];
      const { rerender } = paper({ page: page(""), ...at(...times) });
      const button = line("20:00, 4 done by 20:25");
      button.focus();
      draw(rerender, at("19:50", ...times));
      expect(line("19:50, 5 done by 20:25")).toBe(button);
      expect(document.activeElement).toBe(button);
    });

    it("leaves a run alone when one of its tasks is ticked again hours later", () => {
      const row = (id: string, time: string) => ({ id, name: `Task ${time}`, time });
      const early = [row("a", "20:00"), row("b", "20:10"), row("c", "20:15")];
      const { rerender } = paper({
        page: page(""),
        done: { timed: [...early, row("d", "20:20")], dateOnly: [] },
      });
      fireEvent.click(line("20:00, 4 done by 20:20"));
      fireEvent.click(line("20:00, 4 done by 20:20"));
      draw(rerender, { done: { timed: [...early, row("d", "22:00")], dateOnly: [] } });
      expect(line("20:00, 3 done by 20:15")).toBeTruthy();
      expect(shown()).toEqual(["22:00"]);
    });

    it("keeps Done today a heading when it folds", () => {
      paper(show(0, 4));
      const heading = within(screen.getByTestId("journal-done-today")).getByRole("heading");
      const button = within(heading).getByRole("button", { name: "Done today 4 tasks" });
      expect(button.getAttribute("aria-expanded")).toBe("false");
    });

    it("keeps the line under an open field mounted and focused once the field closes", () => {
      const editor = {
        id: 1,
        target: targetIn(note, 0),
        text: "Woke up early\nCoffee",
        base: ["Woke up early", "Coffee"],
        attempt: null,
      };
      const { rerender } = paper({ editor, ...show(4) });
      const button = line("09:00, 4 done by 09:03");
      button.focus();
      rerender(<JournalPaper {...paperProps(null)} {...show(4)} />);
      expect(screen.queryByLabelText("journal line")).toBeNull();
      expect(line("09:00, 4 done by 09:03")).toBe(button);
      expect(document.activeElement).toBe(button);
      const order = [screen.getByText("Coffee"), button, screen.getByText("12:40")];
      const follows = (a: Node, b: Node) =>
        (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
      expect(follows(order[0], order[1]) && follows(order[1], order[2])).toBe(true);
    });

    it("starts the page with the run under the first block once you empty that block", () => {
      const editor = {
        id: 1,
        target: targetIn(note, 0),
        text: "",
        base: ["Woke up early", "Coffee"],
        attempt: null,
      };
      const { rerender } = paper({ editor, ...show(4) });
      rerender(<JournalPaper {...paperProps(null)} page={page("12:40\n- Tea\n")} {...show(4)} />);
      expect(line("09:00, 4 done by 09:03")).toBeTruthy();
      expect(screen.queryByTestId("journal-gap")).toBeNull();
    });

    it("keeps focus on a row beside a closed run that a new tick joins", () => {
      const quarter = ["20:00", "20:10", "20:20", "20:30"];
      const { rerender } = paper({ page: page(""), ...at(...quarter, "21:20") });
      const loose = screen.getByRole("button", { name: "21:20 Task 21:20, done" });
      loose.focus();
      draw(rerender, at(...quarter, "20:55", "21:20"));
      expect(line("20:00, 5 done by 20:55").getAttribute("aria-expanded")).toBe("false");
      expect(document.activeElement).toBe(loose);
    });
  });

  it("draws the new day's order when the open field moves to another day", () => {
    const friday = { timed: [{ id: "row-1", name: "Water the fern", time: "09:00" }], dateOnly: [] };
    const saturday = { timed: [{ id: "row-2", name: "Buy stamps", time: "00:10" }], dateOnly: [] };
    const nextDay = journalPage("2026-10-27", "0:05\n- Still up\n\n0:20\n- Tea\n");
    const { rerender } = paper({ editor: openNew("23:59"), done: friday });
    expect(screen.getByTestId("journal-done:Water the fern")).toBeTruthy();

    rerender(<JournalPaper {...paperProps(openNew(null, 1))} page={nextDay} done={saturday} />);

    expect(screen.queryByTestId("journal-done:Water the fern")).toBeNull();
    const tick = screen.getByTestId("journal-done:Buy stamps");
    const follows = (a: Element, b: Element) =>
      (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
    expect(follows(screen.getByText("Still up"), tick)).toBe(true);
    expect(follows(tick, screen.getByText("Tea"))).toBe(true);
  });
});
