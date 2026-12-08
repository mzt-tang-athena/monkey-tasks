import * as React from "react";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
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

  it("reads a Return in flight as a delete on a tie", () => {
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
    // The two runs are the same size, so the key reads as the app's: the
    // Return becomes a delete of the line it meant to keep. Known limit,
    // in 20261208-journal-keys-in-flight-of-a-write.
    expect(onChangeText).toHaveBeenLastCalledWith("a\n");
    expect(onReturn).not.toHaveBeenCalled();
  });

  it("deletes a character right after a tap", () => {
    const onChangeText = vi.fn();
    const { rerender } = render(
      <BlockEditor {...props} text={"a"} onChangeText={onChangeText} />,
    );
    // A tap opens a longer block, and the operator deletes its last
    // character before the field reports the new text.
    rerender(
      <BlockEditor
        {...props}
        text={"a\nb"}
        session={1}
        caret={3}
        onChangeText={onChangeText}
      />,
    );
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
 * session's text, a select (the app's caret, a tap, a stale or a
 * foreign one), a key, and the page echoing a text it already sent.
 *
 * The hard rules: a line the app wrote is never lost to a stale key, a
 * line the app never wrote never shows, and only a Return adds a line.
 * A write leaves one frame where the field may still hold the older
 * text; a key in that frame reads as the key itself, so it may add the
 * Return's line. Nothing else is allowed to move.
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

  it("keeps every line the app wrote, and adds none it did not", () => {
    const rnd = seeded(20261210);
    const failures: string[] = [];
    const rounds = 300;
    for (let round = 0; round < rounds; round += 1) {
      const session = () =>
        Array.from({ length: 1 + Math.floor(rnd() * 3) }, () =>
          one(rnd, ["a", "b", "c"]),
        ).join("\n");
      let app = session();
      // What the field holds. It takes each write, except for a key
      // already in flight from the text before the write.
      let field = app;
      let pre = app;
      let inFlight = false;
      const onChangeText = vi.fn();
      const { rerender, unmount } = render(
        <BlockEditor {...props} text={app} onChangeText={onChangeText} />,
      );
      const trace: string[] = [];
      const steps = 1 + Math.floor(rnd() * 5);
      for (let step = 0; step < steps; step += 1) {
        const kind = Math.floor(rnd() * 4);
        if (kind === 0) {
          pre = app;
          app = session();
          rerender(<BlockEditor {...props} text={app} onChangeText={onChangeText} />);
          field = app;
          inFlight = true;
        } else if (kind === 1) {
          act(() => spy.select(Math.floor(rnd() * (app.length + 1))));
        } else if (kind === 2) {
          rerender(<BlockEditor {...props} text={app} onChangeText={onChangeText} />);
        } else {
          // A key on the field's text, or one already in flight from
          // the text before the last write.
          const fromPre = inFlight && rnd() < 0.5;
          const base = fromPre ? pre : field;
          const cut = Math.floor(rnd() * (base.length + 1));
          // A key still in flight only ever inserts: a delete read
          // against older text names a line the field never showed.
          const op = fromPre ? 0 : Math.floor(rnd() * 3);
          const letter = one(rnd, ["x", "\n"]);
          const end = Math.min(base.length, cut + 1 + Math.floor(rnd() * 3));
          const raw =
            op === 0
              ? base.slice(0, cut) + letter + base.slice(cut)
              : op === 1
                ? base.slice(0, Math.max(0, cut - 1)) + base.slice(cut)
                : base.slice(0, cut) + base.slice(end);
          if (raw === base) {
            continue;
          }
          const before = app;
          const key = editBetween(base, raw);
          fireEvent.change(document.querySelector("textarea")!, {
            target: { value: raw },
          });
          const out = (onChangeText.mock.calls.at(-1)?.[0] as string) ?? "";
          const now = lines(out);
          // A line survives unless the key's run touched it.
          const change = editBetween(before, out);
          const reach = change.at + change.deleted.length;
          let start = 0;
          for (const line of lines(before)) {
            const from = start;
            const to = start + line.length;
            start = to + 1;
            const touched = change.at <= to && reach >= from;
            if (!touched && line !== "" && !now.includes(line)) {
              failures.push(
                `round ${round}: ${JSON.stringify(before)} key ${JSON.stringify(key)} -> ${JSON.stringify(out)} lost ${JSON.stringify(line)}`,
              );
            }
          }
          // Only a Return adds a line.
          const room =
            lines(before).length + (key.inserted.includes("\n") ? 1 : 0);
          if (now.length > room) {
            failures.push(
              `round ${round}: ${JSON.stringify(before)} key ${JSON.stringify(key)} raw ${JSON.stringify(raw)} -> ${JSON.stringify(out)} grew a line | ${trace.join(" | ")}`,
            );
          }
          field = out;
          app = out;
          inFlight = false;
          // The page echoes the text the field sent, as it does.
          rerender(<BlockEditor {...props} text={out} onChangeText={onChangeText} />);
        }
        trace.push(`kind ${kind} app ${JSON.stringify(app)} field ${JSON.stringify(field)}`);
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
    // A key reports the field's text, so the app knows what it holds.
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
 * can see, and it must stand exactly.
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
    fireEvent.change(document.querySelector("textarea")!, {
      target: { value: "a\n" },
    });
    expect(last(onChangeText)).toBe("a\n");
  });
});

