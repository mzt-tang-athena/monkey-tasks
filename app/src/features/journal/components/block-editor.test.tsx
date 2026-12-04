import * as React from "react";
import { render } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

/**
 * The field is a native input, and the selection it is told to show is
 * the app's own state. The browser moves the caret itself on a value
 * change, which hides a stale selection, so this file swaps the input
 * for one that records the selection prop it was given.
 */
const spy = vi.hoisted(() => ({
  selections: [] as { start: number; end: number }[],
}));

vi.mock("react-native", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react-native")>();
  const ReactModule = await import("react");
  return {
    ...actual,
    TextInput: ReactModule.forwardRef(function MockInput(
      props: {
        value?: string;
        selection?: { start: number; end: number };
        accessibilityLabel?: string;
      },
      ref: React.Ref<{ focus: () => void }>,
    ) {
      spy.selections.push(props.selection as { start: number; end: number });
      ReactModule.useImperativeHandle(ref, () => ({ focus: () => {} }));
      return ReactModule.createElement("textarea", {
        value: props.value ?? "",
        "aria-label": props.accessibilityLabel,
        onChange: () => {},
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

describe("BlockEditor", () => {
  it("moves the caret with the operator's blank last line", () => {
    const { rerender } = render(
      <BlockEditor {...props} text={"up\ncoffee\n"} />,
    );
    // The operator is on the blank last line Return made.
    expect(spy.selections.at(-1)).toEqual({ start: 10, end: 10 });

    // A save shows a line another app wrote above it.
    rerender(<BlockEditor {...props} text={"up\ncoffee\nwrote this\n"} />);
    expect(spy.selections.at(-1)).toEqual({ start: 21, end: 21 });
  });

  it("keeps the caret where it was when no blank line moved", () => {
    const { rerender } = render(
      <BlockEditor {...props} text={"up\ncoffee"} />,
    );
    rerender(<BlockEditor {...props} text={"up\ncoffee\nwrote this"} />);
    expect(spy.selections.at(-1)).toEqual({ start: 9, end: 9 });
  });
});
