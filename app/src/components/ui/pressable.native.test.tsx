import * as React from "react";
import { render } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { IconButton } from "./icon-button";
import { Pressable } from "./pressable";
import { SectionHeader } from "./section-header";

type NativeProps = React.ComponentProps<typeof Pressable>;

const native = vi.hoisted(() => ({ props: {} as NativeProps }));

vi.mock("react-native", async () => {
  const web = await vi.importActual<typeof import("react-native")>("react-native");
  return { ...web, Platform: { ...web.Platform, OS: "android" } };
});
vi.mock("react-native-gesture-handler", () => ({
  Pressable: (props: NativeProps) => {
    native.props = props;
    return null;
  },
}));

const perform = (actionName: string) =>
  native.props.onAccessibilityAction?.({
    nativeEvent: { actionName },
  } as Parameters<NonNullable<NativeProps["onAccessibilityAction"]>>[0]);

const actions = () => native.props.accessibilityActions?.map(({ name }) => name);

beforeEach(() => {
  native.props = {};
});

describe("a fold on Android", () => {
  it("says it is closed, and Expand presses it", () => {
    const onPress = vi.fn();
    render(<Pressable aria-expanded={false} onPress={onPress} />);
    expect(native.props.accessibilityState).toMatchObject({ expanded: false });
    expect(actions()).toEqual(["expand"]);
    perform("expand");
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it("says it is open, and only Collapse presses it", () => {
    const onPress = vi.fn();
    render(<Pressable aria-expanded onPress={onPress} />);
    expect(native.props.accessibilityState).toMatchObject({ expanded: true });
    expect(actions()).toEqual(["collapse"]);
    perform("expand");
    expect(onPress).not.toHaveBeenCalled();
    perform("collapse");
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it("keeps the press's own actions", () => {
    const onPress = vi.fn();
    const onAction = vi.fn();
    render(
      <Pressable
        aria-expanded={false}
        onPress={onPress}
        accessibilityActions={[{ name: "snooze" }]}
        onAccessibilityAction={onAction}
      />,
    );
    expect(actions()).toEqual(["snooze", "expand"]);
    perform("snooze");
    expect(onAction).toHaveBeenCalledTimes(1);
    expect(onPress).not.toHaveBeenCalled();
  });

  it("adds no action to a press with nothing to open", () => {
    render(<Pressable onPress={vi.fn()} />);
    expect(actions()).toBeUndefined();
  });

  it("reaches a section's fold and a menu button", () => {
    const toggle = vi.fn();
    render(<SectionHeader label="Completed" count={2} expanded={false} onPress={toggle} />);
    perform("expand");
    expect(toggle).toHaveBeenCalledTimes(1);
    const menu = vi.fn();
    render(
      <IconButton label="sort list" expanded onPress={menu}>
        {null}
      </IconButton>,
    );
    perform("collapse");
    expect(menu).toHaveBeenCalledTimes(1);
  });
});
