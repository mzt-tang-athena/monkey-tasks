import * as React from "react";
import { act, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { Text } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { placeBox } from "@/testing/layout";
import { motion } from "@/lib/motion/tokens";
import { TapArea } from "./tap-area";

function pointer(type: string, x: number, y: number) {
  return new PointerEvent(type, {
    bubbles: true,
    cancelable: true,
    pointerId: 1,
    pointerType: "touch",
    isPrimary: true,
    clientX: x,
    clientY: y,
    button: 0,
    buttons: type === "pointerup" ? 0 : 1,
  });
}

const wait = (ms: number) => act(() => new Promise<void>((resolve) => setTimeout(resolve, ms)));

function mount(onTap: () => void) {
  render(
    <GestureHandlerRootView>
      <TapArea onTap={onTap} testID="area">
        <Text>October 2026</Text>
      </TapArea>
    </GestureHandlerRootView>,
  );
  const area = screen.getByTestId("area");
  placeBox(area, { x: 0, y: 0, width: 400, height: 48 });
  return area;
}

async function press(area: HTMLElement, from: [number, number], to: [number, number]) {
  await act(async () => {
    area.dispatchEvent(pointer("pointerdown", ...from));
    area.dispatchEvent(pointer("pointermove", ...to));
    area.dispatchEvent(pointer("pointerup", ...to));
  });
  await wait(50);
}

describe("TapArea", () => {
  it("runs its action on a tap", async () => {
    const onTap = vi.fn();
    const area = mount(onTap);

    await press(area, [200, 24], [200, 24]);

    expect(onTap).toHaveBeenCalledTimes(1);
  });

  it("does nothing for a drag past the hold's slop", async () => {
    const onTap = vi.fn();
    const area = mount(onTap);

    await press(area, [200, 24], [200 + motion.hold.slop * 3, 24]);

    expect(onTap).not.toHaveBeenCalled();
  });

  it("is no control: no tab stop and no role", () => {
    const area = mount(vi.fn());

    expect(area.hasAttribute("tabindex")).toBe(false);
    expect(area.hasAttribute("role")).toBe(false);
    expect(area.querySelector("[tabindex], [role]")).toBeNull();
  });
});
