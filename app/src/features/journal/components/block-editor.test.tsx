import * as React from "react";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ReferenceNote } from "@/types/reference";

/**
 * The field is a native input, and the caret it is told to show is the
 * app's own state. The browser moves the caret itself on a value
 * change, which hides a stale selection, so this file swaps the input
 * for one that records the selection prop it was given. It never
 * reports the selection back by itself: a phone's selection event lands
 * a frame or more after the place, so a test that echoes it at once
 * hides a caret the app sends twice.
 */
const spy = vi.hoisted(() => ({
  selections: [] as ({ start: number; end: number } | undefined)[],
  /** The caret the input reports, as a tap or an arrow key moves it. */
  select: (_at: number) => {},
}));

type MockProps = {
  value?: string;
  selection?: { start: number; end: number };
  accessibilityLabel?: string;
  onChangeText?: (text: string) => void;
  onSelectionChange?: (event: {
    nativeEvent: { selection: { start: number; end: number } };
  }) => void;
};

vi.mock("react-native", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react-native")>();
  const ReactModule = await import("react");
  return {
    ...actual,
    TextInput: ReactModule.forwardRef(function MockInput(
      props: MockProps,
      ref: React.Ref<{ focus: () => void }>,
    ) {
      spy.selections.push(props.selection);
      spy.select = (at) =>
        props.onSelectionChange?.({
          nativeEvent: { selection: { start: at, end: at } },
        });
      ReactModule.useImperativeHandle(ref, () => ({ focus: () => {} }));
      return ReactModule.createElement("textarea", {
        value: props.value ?? "",
        "aria-label": props.accessibilityLabel,
        onChange: (event: React.ChangeEvent<HTMLTextAreaElement>) =>
          props.onChangeText?.(event.target.value),
      });
    }),
  };
});

import { editBetween } from "@/lib/journal/writing";
import { BlockEditor } from "./block-editor";

const props = {
  time: "8:05",
  live: false,
  caret: null,
  session: 0,
  label: "journal line",
  onChangeText: () => {},
  onReturn: () => {},
};

/** The last caret the app placed itself. */
function lastPlaced() {
  return spy.selections.filter((entry) => entry != null).at(-1);
}

/**
 * The clock moves only when a test says so. A key with no `later()`
 * before it lands in the same moment as the write before it, so it is
 * a key in flight of that write.
 */
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
});
afterEach(() => {
  vi.useRealTimers();
});

/** The operator reads what the app wrote before the next key. */
function later(ms = 1000) {
  vi.setSystemTime(Date.now() + ms);
}

describe("BlockEditor", () => {
  it("moves the caret with the operator's blank last line", () => {
    const { rerender } = render(
      <BlockEditor {...props} text={"up\ncoffee\n"} />,
    );
    expect(lastPlaced()).toEqual({ start: 10, end: 10 });

    // A save shows a line another app wrote above it.
    rerender(<BlockEditor {...props} text={"up\ncoffee\nwrote this\n"} />);
    expect(lastPlaced()).toEqual({ start: 21, end: 21 });
  });

  it("keeps the caret where it was when no blank line moved", () => {
    const { rerender } = render(<BlockEditor {...props} text={"up\ncoffee"} />);
    rerender(<BlockEditor {...props} text={"up\ncoffee\nwrote this"} />);
    expect(lastPlaced()).toEqual({ start: 9, end: 9 });
  });

  it("does not save when a tap shows a longer block before a letter", () => {
    const onReturn = vi.fn();
    const { rerender } = render(
      <BlockEditor {...props} text={"solo"} onReturn={onReturn} />,
    );
    // A tap moves the mounted field to a three-line block.
    rerender(
      <BlockEditor
        {...props}
        text={"a\nb\nc"}
        session={1}
        onReturn={onReturn}
      />,
    );
    // One letter makes no new line in the block that is showing, so it
    // must not read as Return against the block that was showing before.
    fireEvent.change(document.querySelector("textarea")!, {
      target: { value: "a\nb\ncX" },
    });
    expect(onReturn).not.toHaveBeenCalled();
  });

  it("saves a Return on a block shorter than the one before", () => {
    const onReturn = vi.fn();
    const { rerender } = render(
      <BlockEditor {...props} text={"a\nb\nc"} onReturn={onReturn} />,
    );
    // A tap moves the mounted field to a one-line block.
    rerender(
      <BlockEditor {...props} text={"solo"} session={1} onReturn={onReturn} />,
    );
    fireEvent.change(document.querySelector("textarea")!, {
      target: { value: "solo\n" },
    });
    expect(onReturn).toHaveBeenCalledWith("solo\n");
  });

  it("puts a key on the block a tap switched to, not the one before", () => {
    const onChangeText = vi.fn();
    const { rerender } = render(
      <BlockEditor {...props} text={"one\ntwo"} onChangeText={onChangeText} />,
    );
    // A tap moves the mounted field to a three-line block, at its end.
    rerender(
      <BlockEditor
        {...props}
        text={"alpha\nbravo\ncharlie"}
        session={1}
        caret={19}
        onChangeText={onChangeText}
      />,
    );
    // The key lands on the old block's text before the field takes the
    // new one. It belongs where the tap put the caret, after charlie.
    fireEvent.change(document.querySelector("textarea")!, {
      target: { value: "one\ntwoX" },
    });
    expect(onChangeText).toHaveBeenLastCalledWith("alpha\nbravo\ncharlieX");
  });

  it("lists references for @ and writes a pick in place", () => {
    const onChangeText = vi.fn();
    const notes: ReferenceNote[] = [
      {
        name: "oatmeal",
        uri: "memory://vault/References/oatmeal.md",
        text: "",
        body: "",
        ingredients: ["oats"],
        categories: ["physical"],
        types: ["recipes"],
        food: true,
      },
    ];
    render(
      <BlockEditor
        {...props}
        text="@"
        session={1}
        references={notes}
        onChangeText={onChangeText}
      />,
    );
    fireEvent.click(
      screen.getByRole("button", { name: "insert reference oatmeal" }),
    );
    expect(onChangeText).toHaveBeenCalledWith("[[oatmeal]]");
  });

  it("filters the list and hides it when nothing matches", () => {
    const notes: ReferenceNote[] = [
      {
        name: "oatmeal",
        uri: "memory://vault/References/oatmeal.md",
        text: "",
        body: "",
        ingredients: ["oats"],
        categories: ["physical"],
        types: ["recipes"],
        food: true,
      },
      {
        name: "chinese-steamed-eggs",
        uri: "memory://vault/References/chinese-steamed-eggs.md",
        text: "",
        body: "",
        ingredients: ["eggs"],
        categories: ["physical"],
        types: ["recipes"],
        food: true,
      },
    ];
    const { rerender } = render(
      <BlockEditor
        {...props}
        text="@oat"
        session={1}
        references={notes}
        onChangeText={() => {}}
      />,
    );
    expect(
      screen.getByRole("button", { name: "insert reference oatmeal" }),
    ).toBeTruthy();
    expect(
      screen.queryByRole("button", {
        name: "insert reference chinese-steamed-eggs",
      }),
    ).toBeNull();

    rerender(
      <BlockEditor
        {...props}
        text="@zzz"
        session={1}
        references={notes}
        onChangeText={() => {}}
      />,
    );
    expect(
      screen.queryByRole("button", { name: /^insert reference/ }),
    ).toBeNull();
  });

  it("leaves the caret to the input while the operator types", () => {
    const onChangeText = vi.fn();
    const { rerender } = render(
      <BlockEditor {...props} text={"up"} onChangeText={onChangeText} />,
    );
    // A keystroke: the input's text goes up through the page's state.
    fireEvent.change(document.querySelector("textarea")!, {
      target: { value: "upc" },
    });
    expect(onChangeText).toHaveBeenCalledWith("upc");
    rerender(
      <BlockEditor {...props} text={"upc"} onChangeText={onChangeText} />,
    );

    // No selection is pushed on the keystroke's render.
    expect(spy.selections.at(-1)).toBeUndefined();
  });

  it("sends a pick's caret once, and never on the keystroke after it", () => {
    const onChangeText = vi.fn();
    const notes: ReferenceNote[] = [
      {
        name: "oatmeal",
        uri: "memory://vault/References/oatmeal.md",
        text: "",
        body: "",
        ingredients: ["oats"],
        categories: ["physical"],
        types: ["recipes"],
        food: true,
      },
    ];
    const { rerender } = render(
      <BlockEditor
        {...props}
        text="@oat"
        session={1}
        references={notes}
        onChangeText={onChangeText}
      />,
    );
    spy.selections.length = 0;
    fireEvent.click(
      screen.getByRole("button", { name: "insert reference oatmeal" }),
    );
    // The pick writes the link and places the caret at its end, once.
    expect(onChangeText).toHaveBeenLastCalledWith("[[oatmeal]]");
    expect(spy.selections.filter((entry) => entry != null)).toEqual([
      { start: 11, end: 11 },
    ]);

    // A key lands before the phone has reported that caret back. Its
    // render must carry no caret, or the input jumps to the pick's end.
    fireEvent.change(document.querySelector("textarea")!, {
      target: { value: "[[oatmeal]] w" },
    });
    rerender(
      <BlockEditor
        {...props}
        text="[[oatmeal]] w"
        session={1}
        references={notes}
        onChangeText={onChangeText}
      />,
    );
    expect(spy.selections.at(-1)).toBeUndefined();
  });

  it("keeps a pick when a key lands before the input takes it", () => {
    const onChangeText = vi.fn();
    const notes: ReferenceNote[] = [
      {
        name: "oatmeal",
        uri: "memory://vault/References/oatmeal.md",
        text: "",
        body: "",
        ingredients: ["oats"],
        categories: ["physical"],
        types: ["recipes"],
        food: true,
      },
    ];
    const { rerender } = render(
      <BlockEditor
        {...props}
        text="@oat"
        session={1}
        references={notes}
        onChangeText={onChangeText}
      />,
    );
    fireEvent.click(
      screen.getByRole("button", { name: "insert reference oatmeal" }),
    );
    expect(onChangeText).toHaveBeenLastCalledWith("[[oatmeal]]");
    // The space key landed on the input's older text before the pick's
    // text reached it, so the input reports "@oat ".
    fireEvent.change(document.querySelector("textarea")!, {
      target: { value: "@oat " },
    });
    expect(onChangeText).toHaveBeenLastCalledWith("[[oatmeal]] ");
    rerender(
      <BlockEditor
        {...props}
        text="[[oatmeal]] "
        session={1}
        references={notes}
        onChangeText={onChangeText}
      />,
    );
    // The link and the key both stay, and the caret sits after them.
    expect(spy.selections.at(-1)).toBeUndefined();
  });

  it("keeps a pick through a second key before the input takes it", () => {
    const onChangeText = vi.fn();
    const notes: ReferenceNote[] = [
      {
        name: "oatmeal",
        uri: "memory://vault/References/oatmeal.md",
        text: "",
        body: "",
        ingredients: ["oats"],
        categories: ["physical"],
        types: ["recipes"],
        food: true,
      },
    ];
    render(
      <BlockEditor
        {...props}
        text="@oat"
        session={1}
        references={notes}
        onChangeText={onChangeText}
      />,
    );
    fireEvent.click(
      screen.getByRole("button", { name: "insert reference oatmeal" }),
    );
    // Two keys land on the input's older text before the pick's text
    // reaches it, so the first change's rewrite cannot be the last word.
    fireEvent.change(document.querySelector("textarea")!, {
      target: { value: "@oat " },
    });
    expect(onChangeText).toHaveBeenLastCalledWith("[[oatmeal]] ");
    fireEvent.change(document.querySelector("textarea")!, {
      target: { value: "@oat x" },
    });
    expect(onChangeText).toHaveBeenLastCalledWith("[[oatmeal]] x");
  });

  it("keeps a mid-line pick when a key lands before the input takes it", () => {
    const onChangeText = vi.fn();
    const notes: ReferenceNote[] = [
      {
        name: "oatmeal",
        uri: "memory://vault/References/oatmeal.md",
        text: "",
        body: "",
        ingredients: ["oats"],
        categories: ["physical"],
        types: ["recipes"],
        food: true,
      },
    ];
    render(
      <BlockEditor
        {...props}
        text="ate @oat today"
        caret={8}
        session={1}
        references={notes}
        onChangeText={onChangeText}
      />,
    );
    fireEvent.click(
      screen.getByRole("button", { name: "insert reference oatmeal" }),
    );
    expect(onChangeText).toHaveBeenLastCalledWith("ate [[oatmeal]] today");
    // The key lands at the caret inside the line, on the old text.
    fireEvent.change(document.querySelector("textarea")!, {
      target: { value: "ate @oatX today" },
    });
    expect(onChangeText).toHaveBeenLastCalledWith("ate [[oatmeal]]X today");
  });

  it("places no caret when a keystroke's echo lands late", () => {
    const onChangeText = vi.fn();
    const { rerender } = render(
      <BlockEditor {...props} text={"up"} onChangeText={onChangeText} />,
    );
    // Two keys land before the page renders either, as they do when the
    // phone is faster than the page.
    fireEvent.change(document.querySelector("textarea")!, {
      target: { value: "upc" },
    });
    fireEvent.change(document.querySelector("textarea")!, {
      target: { value: "upcd" },
    });
    spy.selections.length = 0;
    // The page's renders arrive in order, and the first echo lands after
    // the second key. It is the field's own text, not another app's.
    rerender(
      <BlockEditor {...props} text={"upc"} onChangeText={onChangeText} />,
    );
    rerender(
      <BlockEditor {...props} text={"upcd"} onChangeText={onChangeText} />,
    );
    expect(spy.selections.filter((entry) => entry != null)).toEqual([]);
  });

  it("types where a tap put the caret after a save replaced the text", () => {
    const onChangeText = vi.fn();
    const { rerender } = render(
      <BlockEditor
        {...props}
        text={"up\ncoffee"}
        onChangeText={onChangeText}
      />,
    );
    // A save shows a line another app wrote. The caret stays after
    // coffee, where the input already has it, so no report comes back.
    rerender(
      <BlockEditor
        {...props}
        text={"up\ncoffee\nwrote this"}
        onChangeText={onChangeText}
      />,
    );
    // The operator taps after "up" and types there.
    act(() => spy.select(2));
    fireEvent.change(document.querySelector("textarea")!, {
      target: { value: "upX\ncoffee\nwrote this" },
    });
    expect(onChangeText).toHaveBeenLastCalledWith("upX\ncoffee\nwrote this");
  });

  it("keeps the app's line when a key lags a second write", () => {
    const onChangeText = vi.fn();
    const { rerender } = render(
      <BlockEditor {...props} text={"a\nb"} onChangeText={onChangeText} />,
    );
    // Return saves the line and leaves a blank one under it.
    fireEvent.change(document.querySelector("textarea")!, {
      target: { value: "a\nb\n" },
    });
    // The page shows the Return's own text, then the merge.
    rerender(<BlockEditor {...props} text={"a\nb\n"} onChangeText={onChangeText} />);
    rerender(
      <BlockEditor {...props} text={"a\nb\nc\n"} onChangeText={onChangeText} />,
    );
    // The native field refused the second write, so the next key comes
    // back against the text it held. The line the app wrote survives.
    fireEvent.change(document.querySelector("textarea")!, {
      target: { value: "a\nb\nx" },
    });
    expect(onChangeText).toHaveBeenLastCalledWith("a\nb\nc\nx");
  });

  it("adds a Return in flight on a tie, and keeps the app's line", () => {
    const onChangeText = vi.fn();
    const onReturn = vi.fn();
    const { rerender } = render(
      <BlockEditor
        {...props}
        text={"a"}
        onChangeText={onChangeText}
        onReturn={onReturn}
      />,
    );
    // A tap writes a longer block, and the operator's Return, pressed on
    // the text the field held, lands before the field takes the write.
    rerender(
      <BlockEditor
        {...props}
        text={"a\nb"}
        session={1}
        caret={3}
        onChangeText={onChangeText}
        onReturn={onReturn}
      />,
    );
    fireEvent.change(document.querySelector("textarea")!, {
      target: { value: "a\n" },
    });
    // The two runs are the same size. The key lands within a flight of
    // the write, so it is the Return: it adds its line at the app's
    // caret and keeps the line the tap showed.
    expect(onChangeText).toHaveBeenLastCalledWith("a\nb\n");
    expect(onReturn).toHaveBeenCalledWith("a\nb\n");
  });

  it("never removes the app's line for a delete in flight", () => {
    const onChangeText = vi.fn();
    const { rerender } = render(
      <BlockEditor {...props} text={"ab"} onChangeText={onChangeText} />,
    );
    rerender(
      <BlockEditor
        {...props}
        text={"ab\nb"}
        session={1}
        caret={4}
        onChangeText={onChangeText}
      />,
    );
    // A backspace pressed on the older text lands after the write. The
    // `b` before the app's caret is the app's line, not the one it hit.
    fireEvent.change(document.querySelector("textarea")!, {
      target: { value: "a" },
    });
    expect(onChangeText).toHaveBeenLastCalledWith("ab\nb");
  });

  it("deletes a character soon after the field reports the tap's caret", () => {
    const onChangeText = vi.fn();
    const onReturn = vi.fn();
    const { rerender } = render(
      <BlockEditor
        {...props}
        text={"a"}
        onChangeText={onChangeText}
        onReturn={onReturn}
      />,
    );
    rerender(
      <BlockEditor
        {...props}
        text={"a\nb"}
        session={1}
        caret={3}
        onChangeText={onChangeText}
        onReturn={onReturn}
      />,
    );
    // The field took the tap's text and says so, and the operator is
    // quick.
    act(() => spy.select(3));
    later(150);
    fireEvent.change(document.querySelector("textarea")!, {
      target: { value: "a\n" },
    });
    expect(onChangeText).toHaveBeenLastCalledWith("a\n");
    expect(onReturn).not.toHaveBeenCalled();
  });

  it("drops a replace in flight rather than half of it", () => {
    const onChangeText = vi.fn();
    const { rerender } = render(
      <BlockEditor {...props} text={"teh"} onChangeText={onChangeText} />,
    );
    rerender(
      <BlockEditor
        {...props}
        text={"one\ntwo"}
        session={1}
        caret={7}
        onChangeText={onChangeText}
      />,
    );
    // Autocorrect turns teh into the on the older text.
    fireEvent.change(document.querySelector("textarea")!, {
      target: { value: "the" },
    });
    expect(onChangeText).toHaveBeenLastCalledWith("one\ntwo");
  });

  it("deletes a character right after a tap", () => {
    const onChangeText = vi.fn();
    const { rerender } = render(
      <BlockEditor {...props} text={"a"} onChangeText={onChangeText} />,
    );
    // A tap opens a longer block, and the operator deletes its last
    // character once they see it.
    rerender(
      <BlockEditor
        {...props}
        text={"a\nb"}
        session={1}
        caret={3}
        onChangeText={onChangeText}
      />,
    );
    later();
    fireEvent.change(document.querySelector("textarea")!, {
      target: { value: "a\n" },
    });
    expect(onChangeText).toHaveBeenLastCalledWith("a\n");
  });

  it("records the caret a key left when it lands on the app's caret", () => {
    const onChangeText = vi.fn();
    const notes: ReferenceNote[] = [
      {
        name: "oatmeal",
        uri: "memory://vault/References/oatmeal.md",
        text: "",
        body: "",
        ingredients: ["oats"],
        categories: ["physical"],
        types: ["recipes"],
        food: true,
      },
    ];
    const { rerender } = render(
      <BlockEditor
        {...props}
        text="@oat today"
        session={1}
        caret={4}
        references={notes}
        onChangeText={onChangeText}
      />,
    );
    // The pick writes the link and puts the app's caret after it.
    fireEvent.click(
      screen.getByRole("button", { name: "insert reference oatmeal" }),
    );
    rerender(
      <BlockEditor
        {...props}
        text="[[oatmeal]] today"
        session={1}
        caret={4}
        references={notes}
        onChangeText={onChangeText}
      />,
    );
    // Return lands on the app's caret, before the field reports it.
    fireEvent.change(document.querySelector("textarea")!, {
      target: { value: "[[oatmeal]]\n today" },
    });
    // A save merges a line another app wrote under the operator's line.
    rerender(
      <BlockEditor
        {...props}
        text="[[oatmeal]]\n today\nwrote this"
        session={1}
        caret={4}
        references={notes}
        onChangeText={onChangeText}
      />,
    );
    // The caret follows the Return, not the pick that came before it.
    expect(lastPlaced()).toEqual({ start: 12, end: 12 });
  });

  it("puts a key on the pick's caret while the field still lags", () => {
    const onChangeText = vi.fn();
    const notes: ReferenceNote[] = [
      {
        name: "oatmeal",
        uri: "memory://vault/References/oatmeal.md",
        text: "",
        body: "",
        ingredients: ["oats"],
        categories: ["physical"],
        types: ["recipes"],
        food: true,
      },
    ];
    const { rerender } = render(
      <BlockEditor
        {...props}
        text="@oat"
        session={1}
        references={notes}
        onChangeText={onChangeText}
      />,
    );
    fireEvent.click(
      screen.getByRole("button", { name: "insert reference oatmeal" }),
    );
    rerender(
      <BlockEditor
        {...props}
        text="[[oatmeal]]"
        session={1}
        references={notes}
        onChangeText={onChangeText}
      />,
    );
    // The field took the link and put its caret at 2, and says so.
    act(() => spy.select(2));
    // The app's caret is the one meant, so it goes on again.
    expect(lastPlaced()).toEqual({ start: 11, end: 11 });
    // The key lands where the field's own caret was. It belongs after
    // the link, where the app's caret is.
    fireEvent.change(document.querySelector("textarea")!, {
      target: { value: "[[Xoatmeal]]" },
    });
    expect(onChangeText).toHaveBeenLastCalledWith("[[oatmeal]]X");
  });
});


/**
 * Random orders of the events a focused field sees: the app writing a
 * session's text, the field taking it, a tap, a key, and the page
 * echoing a text it already sent.
 *
 * A write leaves a frame where the field still holds the older text. A
 * key in that frame is in flight, and it may insert or delete. It adds
 * what it typed, and it never removes a line the app wrote after it
 * left. A key on the text the field shows stands exactly. Only a Return
 * adds a line.
 */
describe("any order of writes, selects, keys and echoes", () => {
  function seeded(seed: number) {
    let state = seed;
    return () => {
      state = (state + 0x6d2b79f5) | 0;
      let t = Math.imul(state ^ (state >>> 15), 1 | state);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const one = <T,>(rnd: () => number, list: T[]): T =>
    list[Math.floor(rnd() * list.length)];
  const lines = (text: string) => text.split("\n");

  it("keeps every line the app wrote, and loses no key", { timeout: 60_000 }, () => {
    const rnd = seeded(20261210);
    const failures: string[] = [];
    const rounds = 2000;
    for (let round = 0; round < rounds; round += 1) {
      const session = () =>
        Array.from({ length: 1 + Math.floor(rnd() * 3) }, () =>
          one(rnd, ["a", "b", "c"]),
        ).join("\n");
      let app = session();
      // What the field holds. A write waits until the field takes it,
      // and a key before then is in flight from the text it still holds.
      let field = app;
      let waiting = false;
      const onChangeText = vi.fn();
      const { rerender, unmount } = render(
        <BlockEditor {...props} text={app} onChangeText={onChangeText} />,
      );
      const show = (text: string) =>
        rerender(
          <BlockEditor {...props} text={text} onChangeText={onChangeText} />,
        );
      // The field takes the app's text and reports the caret the app
      // put there. The operator then sees it before the next key.
      const take = () => {
        if (!waiting) {
          return;
        }
        field = app;
        waiting = false;
        const placed = lastPlaced();
        if (placed != null) {
          act(() => spy.select(placed.start));
        }
        // The operator reacts in a tenth of a second or more.
        later(100 + Math.floor(rnd() * 900));
      };
      const trace: string[] = [];
      const steps = 1 + Math.floor(rnd() * 6);
      for (let step = 0; step < steps; step += 1) {
        const kind = Math.floor(rnd() * 5);
        if (kind === 0) {
          // A second write lands after the first, as the field takes
          // them in order.
          take();
          const next = session();
          if (next === app) {
            continue;
          }
          app = next;
          show(app);
          waiting = true;
        } else if (kind === 1) {
          take();
        } else if (kind === 2) {
          // A tap. It is a second touch after the one that wrote, so the
          // field has taken that write by then. A report on the older
          // text that hits the app's caret would end the window early;
          // the ADR names that limit.
          take();
          act(() => spy.select(Math.floor(rnd() * (field.length + 1))));
        } else if (kind === 3) {
          show(app);
        } else {
          const flight = waiting;
          const base = field;
          const cut = Math.floor(rnd() * (base.length + 1));
          const op = Math.floor(rnd() * 3);
          const letter = one(rnd, ["x", "\n"]);
          const end = Math.min(base.length, cut + 1 + Math.floor(rnd() * 3));
          const raw =
            op === 0
              ? base.slice(0, cut) + letter + base.slice(cut)
              : op === 1
                ? base.slice(0, Math.max(0, cut - 1)) + base.slice(cut)
                : base.slice(0, cut) + base.slice(end);
          // A report that matches the app's text changes nothing, and
          // the test's textarea sends no event for it.
          if (raw === base || raw === app) {
            continue;
          }
          const before = app;
          const key = editBetween(base, raw);
          if (flight) {
            // A key in flight lands up to a few frames after the write.
            later(Math.floor(rnd() * 200));
          }
          fireEvent.change(document.querySelector("textarea")!, {
            target: { value: raw },
          });
          const out = (onChangeText.mock.calls.at(-1)?.[0] as string) ?? "";
          const now = lines(out);
          const change = editBetween(before, out);
          const report = (what: string) =>
            failures.push(
              `round ${round}: ${flight ? "in flight" : "on the field"} ${JSON.stringify(before)} key ${JSON.stringify(key)} raw ${JSON.stringify(raw)} -> ${JSON.stringify(out)} ${what} | ${trace.join(" | ")}`,
            );
          if (!flight && out !== raw) {
            // A key on the text the field shows stands exactly.
            report("moved the key");
          }
          if (flight) {
            // A key in flight adds what it typed: at the app's caret, or
            // as the field reported it when that is the smaller run.
            const typed =
              key.inserted === "" ||
              out === raw ||
              (change.deleted === "" &&
                change.inserted.length === key.inserted.length);
            if (!typed) {
              report("lost what it typed");
            }
            // It never removes a line the app wrote after it left. It
            // may type into one, at the app's caret.
            const older = [...lines(base)];
            const reach = change.at + change.deleted.length;
            let from = 0;
            for (const line of lines(before)) {
              const to = from + line.length;
              const was = older.indexOf(line);
              if (was >= 0) {
                older.splice(was, 1);
              } else if (line !== "" && change.at <= from && reach >= to) {
                report(`removed the app's ${JSON.stringify(line)}`);
              }
              from = to + 1;
            }
          }
          // Only a Return adds a line.
          const room =
            lines(before).length + (key.inserted.includes("\n") ? 1 : 0);
          if (now.length > room) {
            report("grew a line");
          }
          app = out;
          field = raw;
          waiting = out !== raw;
          // The page echoes the text the field sent, as it does.
          show(out);
          if (!waiting) {
            later();
          }
        }
        trace.push(
          `kind ${kind} app ${JSON.stringify(app)} field ${JSON.stringify(field)}`,
        );
      }
      unmount();
    }
    expect(failures).toEqual([]);
  });

  it("deletes a line the field shows once a key has closed the window", () => {
    const onChangeText = vi.fn();
    const { rerender } = render(
      <BlockEditor {...props} text={"a"} onChangeText={onChangeText} />,
    );
    // The app opens a session on a longer block.
    rerender(<BlockEditor {...props} text={"a\nb"} onChangeText={onChangeText} />);
    // The operator sees the block, and a key reports the field's text,
    // so the app knows what it holds.
    later();
    fireEvent.change(document.querySelector("textarea")!, {
      target: { value: "a\nb\n" },
    });
    // The operator deletes the line they see.
    fireEvent.change(document.querySelector("textarea")!, {
      target: { value: "a\n" },
    });
    expect(onChangeText).toHaveBeenLastCalledWith("a\n");
  });
});

/**
 * The shapes a review found losing a line. The field holds the app's
 * text, so each key here is a delete the operator made on a line they
 * can see, after they saw it, and it must stand exactly.
 */
describe("a key the field reports", () => {
  const last = (mock: ReturnType<typeof vi.fn>) =>
    (mock.mock.calls.at(-1)?.[0] as string) ?? "";

  it("stands after two writes and a select", () => {
    const onChangeText = vi.fn();
    const { rerender } = render(
      <BlockEditor {...props} text={"a"} onChangeText={onChangeText} />,
    );
    rerender(<BlockEditor {...props} text={"a\nb"} onChangeText={onChangeText} />);
    rerender(<BlockEditor {...props} text={"a\nb\nc"} onChangeText={onChangeText} />);
    act(() => spy.select(3));
    later();
    fireEvent.change(document.querySelector("textarea")!, {
      target: { value: "a\nb\n" },
    });
    expect(last(onChangeText)).toBe("a\nb\n");
  });

  it("stands when a late select arrives for older text", () => {
    const onChangeText = vi.fn();
    const { rerender } = render(
      <BlockEditor {...props} text={"a"} onChangeText={onChangeText} />,
    );
    rerender(<BlockEditor {...props} text={"a\nb\nc"} onChangeText={onChangeText} />);
    act(() => spy.select(1));
    later();
    fireEvent.change(document.querySelector("textarea")!, {
      target: { value: "a\nb\n" },
    });
    expect(last(onChangeText)).toBe("a\nb\n");
  });

  it("stands when a tap lands in the same frame", () => {
    const onChangeText = vi.fn();
    const { rerender } = render(
      <BlockEditor {...props} text={"a"} onChangeText={onChangeText} />,
    );
    rerender(<BlockEditor {...props} text={"a\nb"} onChangeText={onChangeText} />);
    act(() => spy.select(1));
    later();
    fireEvent.change(document.querySelector("textarea")!, {
      target: { value: "a\n" },
    });
    expect(last(onChangeText)).toBe("a\n");
  });

  it("stands when an echo lands out of order", () => {
    const onChangeText = vi.fn();
    const { rerender } = render(
      <BlockEditor {...props} text={"a"} onChangeText={onChangeText} />,
    );
    rerender(<BlockEditor {...props} text={"a\nb"} onChangeText={onChangeText} />);
    rerender(<BlockEditor {...props} text={"a"} onChangeText={onChangeText} />);
    rerender(<BlockEditor {...props} text={"a\nb"} onChangeText={onChangeText} />);
    later();
    fireEvent.change(document.querySelector("textarea")!, {
      target: { value: "a\n" },
    });
    expect(last(onChangeText)).toBe("a\n");
  });
});

