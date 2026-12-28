import { expect, it, vi } from "vitest";
import { expoHandle } from "@/testing/expo-handle";
import { openTaskClock, openTaskDb } from "./open";

vi.mock("expo-sqlite", () => ({
  openDatabaseSync: () => ({ ...expoHandle(":memory:").handle, closeSync: vi.fn() }),
}));

it("reads the phone's clock again after a transaction that rolls back", () => {
  const db = openTaskDb();
  const { offset, node } = openTaskClock();
  expect(() =>
    db.transaction(() => {
      openTaskClock().observeServerTime(Date.now() + 60_000);
      throw new Error("the disk is full");
    }),
  ).toThrow("the disk is full");
  expect(openTaskClock().offset).toBe(offset);
  expect(openTaskClock().node).toBe(node);
});
