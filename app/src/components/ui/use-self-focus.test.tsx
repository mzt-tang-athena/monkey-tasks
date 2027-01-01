import * as React from "react";
import { act, render, screen } from "@testing-library/react";
import { Platform, type TextInputProps } from "react-native";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TextInput } from "./text-input";

const phone = vi.hoisted(() => ({ layOut: () => {} }));

vi.mock("react-native", async (load) => {
  const web = await load<typeof import("react-native")>();
  const { useLayoutEffect } = await import("react");
  function NativeField({
    ref,
    autoFocus,
    onFocus,
    onBlur,
    onContentSizeChange,
    "aria-label": label,
  }: TextInputProps & { ref?: React.RefObject<HTMLTextAreaElement | null> }) {
    useLayoutEffect(() => {
      phone.layOut = () => onContentSizeChange?.({ nativeEvent: {} } as never);
    });
    return (
      <textarea
        ref={ref}
        autoFocus={autoFocus}
        onFocus={onFocus as never}
        onBlur={onBlur as never}
        aria-label={label}
      />
    );
  }
  return { ...web, Platform: { ...web.Platform }, TextInput: NativeField };
});

const setPlatform = (os: string) => {
  (Platform as { OS: string }).OS = os;
};
const layOut = () => act(() => phone.layOut());
const field = () => screen.getByRole("textbox", { name: "Note" });
const focus = vi.spyOn(HTMLTextAreaElement.prototype, "focus");

beforeEach(() => {
  setPlatform("android");
  focus.mockClear();
});
afterEach(() => setPlatform("web"));

describe("a field that focuses itself, on Android", () => {
  it("takes focus once the phone has laid it out, and not before", () => {
    render(<TextInput aria-label="Note" autoFocus />);
    expect(document.activeElement).not.toBe(field());

    layOut();
    expect(document.activeElement).toBe(field());
  });

  it("asks for focus once, however often its text changes size", () => {
    render(<TextInput aria-label="Note" autoFocus />);
    layOut();
    layOut();
    expect(focus).toHaveBeenCalledTimes(1);
  });

  it("stays left when its text changes size after the user moved on", () => {
    const { rerender } = render(<TextInput aria-label="Note" autoFocus />);
    layOut();
    act(() => field().blur());
    rerender(<TextInput aria-label="Note" autoFocus />);
    layOut();
    expect(document.activeElement).toBe(document.body);
  });

  it("stays left when the user came and went before its first layout", () => {
    render(<TextInput aria-label="Note" autoFocus />);
    act(() => field().focus());
    act(() => field().blur());
    layOut();
    expect(document.activeElement).toBe(document.body);
  });

  it("takes no focus when it closed before its first layout", () => {
    const { unmount } = render(<TextInput aria-label="Note" autoFocus />);
    unmount();
    layOut();
    expect(focus).not.toHaveBeenCalled();
  });

  it("tells its owner of each size and of its focus", () => {
    const onContentSizeChange = vi.fn();
    const onFocus = vi.fn();
    render(
      <TextInput
        aria-label="Note"
        autoFocus
        onContentSizeChange={onContentSizeChange}
        onFocus={onFocus}
      />,
    );
    layOut();
    layOut();
    expect(onContentSizeChange).toHaveBeenCalledTimes(2);
    expect(onFocus).toHaveBeenCalledTimes(1);
  });
});

it("a field that does not focus itself never takes focus, and tells its owner", () => {
  const onContentSizeChange = vi.fn();
  render(<TextInput aria-label="Note" onContentSizeChange={onContentSizeChange} />);
  layOut();
  expect(focus).not.toHaveBeenCalled();
  expect(onContentSizeChange).toHaveBeenCalledTimes(1);
});

it("its owner's ref reaches the field", () => {
  const ref = React.createRef<React.ComponentRef<typeof TextInput>>();
  render(<TextInput aria-label="Note" ref={ref} />);
  expect(ref.current).toBe(field());
});

it("on the web a field takes focus as it mounts", () => {
  setPlatform("web");
  render(<TextInput aria-label="Note" autoFocus />);
  expect(document.activeElement).toBe(field());
});
