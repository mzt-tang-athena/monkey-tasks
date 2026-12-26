import * as React from "react";
import { render } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

const { hasKeptLines, screens } = vi.hoisted(() => ({
  hasKeptLines: vi.fn<() => boolean>(),
  screens: new Map<string, { lazy?: boolean }>(),
}));

vi.mock("@/lib/journal/kept-lines", () => ({ hasKeptLines }));
vi.mock("expo-router", () => {
  function Tabs({ children }: { children: React.ReactNode }) {
    return children;
  }
  Tabs.Screen = function Screen({ name, options }: { name: string; options: { lazy?: boolean } }) {
    screens.set(name, options);
    return null;
  };
  return { Tabs };
});

import TabsLayout from "@/app/(tabs)/_layout";

beforeEach(() => screens.clear());

it("mounts the Journal at the start when a line waits", () => {
  hasKeptLines.mockReturnValue(true);
  render(<TabsLayout />);
  expect(screens.get("journal")?.lazy).toBe(false);
});

it("leaves the Journal until you open it when no line waits", () => {
  hasKeptLines.mockReturnValue(false);
  render(<TabsLayout />);
  expect(screens.get("journal")?.lazy).toBe(true);
});
