import { describe, expect, it } from "vitest";
import {
  describeLastSync,
  describeParkedReason,
  describeParkedSettle,
  describeUnsent,
} from "./format";

const NOW = 1_800_000_000_000;

describe("describeLastSync", () => {
  it.each([
    [null, "Never"],
    [NOW - 10_000, "Just now"],
    [NOW - 3 * 60_000, "3 min ago"],
    [NOW - 125 * 60_000, "2 h ago"],
    [NOW - 49 * 3_600_000, "2 d ago"],
    [NOW + 5_000, "Just now"],
  ])("reads %s as %s", (at, text) => {
    expect(describeLastSync(at, NOW)).toBe(text);
  });
});

describe("describeUnsent", () => {
  it.each([
    [0, "Nothing waiting"],
    [1, "1 change waiting"],
    [12, "12 changes waiting"],
  ])("reads %s as %s", (count, text) => {
    expect(describeUnsent(count)).toBe(text);
  });
});

describe("a held back change", () => {
  const change = (source: "pull" | "push", reason: string) => ({
    id: 7,
    source,
    reason,
    message: "m",
    field: "due",
    item: "Call Mum",
  });

  it.each([
    ["pull", "ahead", "The server sent it stamped too far ahead"],
    ["pull", "rule", "The server sent it, and it breaks a task rule"],
    ["pull", "schema", "This app cannot read the server's change yet"],
    ["pull", "a later reason", "This app refused the server's change"],
    ["push", "ahead", "This phone's change is stamped too far ahead"],
    ["push", "rule", "This phone's change breaks a task rule"],
    ["push", "schema", "Sync cannot read this phone's change"],
    ["push", "a later reason", "This phone's change was refused"],
  ] as const)("a %s refused for %s gives its reason", (source, reason, text) => {
    expect(describeParkedReason(change(source, reason))).toContain(text);
  });

  it.each([
    ["pull", "rule", "this phone takes it once the item allows it"],
    ["pull", "ahead", "this phone goes without it"],
    ["pull", "schema", "this phone goes without it"],
    ["push", "rule", "the item goes back to the server's value"],
    ["push", "schema", "the item goes back to the server's value"],
  ] as const)("a %s refused for %s says what Drop does", (source, reason, text) => {
    expect(describeParkedSettle(change(source, reason))).toContain(text);
  });
});
