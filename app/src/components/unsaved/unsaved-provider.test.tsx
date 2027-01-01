import * as React from "react";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { OverlayHost } from "@/components/ui/overlay-host";
import { Toast } from "@/components/ui/toast";
import type { UnsavedEntry } from "@/lib/unsaved/queue";
import { useReportUnsaved } from "@/lib/unsaved/use-report-unsaved";
import { bottomBar, spacing } from "@/theme/tokens";
import { UnsavedProvider } from "./unsaved-provider";

const phone = vi.hoisted(() => ({ keyboard: 0 }));

vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 20, left: 0 }),
}));
vi.mock("react-native-keyboard-controller", () => ({
  useKeyboardState: (pick: (state: { height: number }) => number) =>
    pick({ height: phone.keyboard }),
}));

const pressed = vi.fn();
const BAR = 20 + bottomBar.row + spacing.s;

function Owner() {
  const entries: UnsavedEntry[] = [1, 2].map((failedAt) => ({
    key: `${failedAt}`,
    failedAt,
    message: `Text ${failedAt} is not saved.`,
    actions: [
      { label: "Retry", accessibilityLabel: "retry", onPress: () => pressed(failedAt) },
    ],
  }));
  useReportUnsaved("owner", entries);
  return <Toast message="Task deleted" bottom={BAR} />;
}

const show = () =>
  render(
    <OverlayHost>
      <UnsavedProvider>
        <Owner />
      </UnsavedProvider>
    </OverlayHost>,
  );
const bottomOf = (words: string) => {
  const alert = screen.getAllByRole("alert").find(({ textContent }) => textContent?.includes(words));
  return parseFloat(getComputedStyle(alert!.parentElement!).bottom);
};

beforeEach(() => {
  phone.keyboard = 0;
  pressed.mockReset();
});

describe("where an unsaved message sits", () => {
  it.each([
    ["above the tab bar", 0, BAR],
    ["above the tab bar with a keyboard lower than it", 30, BAR],
    ["above the keyboard", 300, 300 + spacing.s],
  ])("is %s, with a short message over it", (_where, keyboard, bottom) => {
    phone.keyboard = keyboard;
    show();

    expect(bottomOf("Text 2")).toBe(bottom);
    expect(bottomOf("Task deleted")).toBe(bottom + spacing.s);
  });
});

it("takes no press until it has been up for a moment", async () => {
  vi.useFakeTimers();
  show();
  const retry = () => screen.getByRole("button", { name: "retry" });
  fireEvent.click(retry());
  act(() => void vi.advanceTimersByTime(399));
  fireEvent.click(retry());
  expect(pressed).not.toHaveBeenCalled();
  act(() => void vi.advanceTimersByTime(1));
  fireEvent.click(retry());

  expect(pressed.mock.calls).toEqual([[2]]);
  vi.useRealTimers();
});
