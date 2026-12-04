import * as React from "react";
import { fireEvent, render, screen } from "@testing-library/react";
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
    const { rerender } = render(
      <BlockEditor {...props} text={"up\ncoffee"} />,
    );
    rerender(<BlockEditor {...props} text={"up\ncoffee\nwrote this"} />);
    expect(lastPlaced()).toEqual({ start: 9, end: 9 });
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
    expect(screen.getByRole("button", { name: "insert reference oatmeal" })).toBeTruthy();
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
    expect(screen.queryByRole("button", { name: /^insert reference/ })).toBeNull();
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
    rerender(<BlockEditor {...props} text={"upc"} onChangeText={onChangeText} />);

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
    rerender(<BlockEditor {...props} text={"upc"} onChangeText={onChangeText} />);
    rerender(
      <BlockEditor {...props} text={"upcd"} onChangeText={onChangeText} />,
    );
    expect(spy.selections.filter((entry) => entry != null)).toEqual([]);
  });
});
