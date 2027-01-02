import * as React from "react";
import { render } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import type { Pressable } from "@/components/ui/pressable";
import { FoldLine } from "./fold-line";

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

const roleOf = (time: string | null) => {
  render(
    <FoldLine words={{ time, text: "4 done", name: "4 done" }} open={false} onPress={vi.fn()} />,
  );
  return native.props.accessibilityRole;
};

it("is a heading for Done today and a button for a run, on the one node Android focuses", () => {
  expect(roleOf(null)).toBe("header");
  expect(roleOf("09:00")).toBe("button");
});
