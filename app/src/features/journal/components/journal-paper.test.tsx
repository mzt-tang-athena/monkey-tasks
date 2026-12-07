import * as React from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { journalPage } from "@/lib/journal/format";
import { openNew } from "@/lib/journal/writing";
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
    onStart: vi.fn(),
    onEdit: vi.fn(),
    onText: vi.fn(),
    onReturn: vi.fn(),
    onBlur: vi.fn(),
    onReference: vi.fn(),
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
    onStart: vi.fn(),
    onEdit,
    onText: vi.fn(),
    onReturn: vi.fn(),
    onBlur: vi.fn(),
    onReference: vi.fn(),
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
    const [block, ordinal, line] = onEdit.mock.calls[0];
    expect(block.time).toBe("8:05");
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
        onStart={vi.fn()}
        onEdit={vi.fn()}
        onText={vi.fn()}
        onReturn={vi.fn()}
        onBlur={vi.fn()}
        onReference={vi.fn()}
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

  it("keeps the caret on the operator's line when a merge adds one", () => {
    const editor = {
      id: 1,
      target: { kind: "block" as const, ordinal: 0, time: "8:05" },
      text: "Woke up early\nCoffee\n",
      base: ["Woke up early", "Coffee"],
      attempt: null,
    };
    const { rerender } = paper({ editor });
    const field = screen.getByLabelText("journal line") as HTMLTextAreaElement;
    // The operator is on the blank last line, where Return left them.
    expect(field.selectionStart).toBe(editor.text.length);

    rerender(
      <JournalPaper
        page={page()}
        editor={{
          ...editor,
          text: "Woke up early\nCoffee\nAte: toast #food\n",
        }}
        session={0}
        caret={null}
        clock="09:00"
        references={[]}
        onStart={vi.fn()}
        onEdit={vi.fn()}
        onText={vi.fn()}
        onReturn={vi.fn()}
        onBlur={vi.fn()}
        onReference={vi.fn()}
      />,
    );
    const merged = screen.getByLabelText("journal line") as HTMLTextAreaElement;
    expect(merged.value).toBe("Woke up early\nCoffee\nAte: toast #food\n");
    // The caret followed the operator's blank line below the new one.
    expect(merged.selectionStart).toBe(merged.value.length);
  });

  it("edits a block in place with its bullets", () => {
    const { props } = paper({
      editor: {
        id: 1,
        target: { kind: "block", ordinal: 0, time: "8:05" },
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
      target: { kind: "block" as const, ordinal: 0, time: "8:05" },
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
          target: { kind: "block", ordinal: 1, time: "12:40" },
          text: "Ate: [[oatmeal]] #food",
        }}
      />,
    );
    const moved = screen.getByLabelText("journal line") as HTMLTextAreaElement;
    expect(moved).toBe(field);
    expect(moved.value).toBe("Ate: [[oatmeal]] #food");
  });
});
