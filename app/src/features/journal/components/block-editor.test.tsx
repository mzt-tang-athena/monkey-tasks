import * as React from "react";
import { fireEvent, render } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

/**
 * The field is a native input, and the caret it is told to show is the
 * app's own state. The browser moves the caret itself on a value
 * change, which hides a stale selection, so this file swaps the input
 * for one that records the selection prop it was given and reports the
 * selection back, as the native input does.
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
      ReactModule.useEffect(() => {
        if (props.selection != null) {
          props.onSelectionChange?.({
            nativeEvent: { selection: props.selection },
          });
        }
      });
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
});
