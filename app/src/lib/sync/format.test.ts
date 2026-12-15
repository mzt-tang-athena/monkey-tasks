import { describe, expect, it } from "vitest";
import { describeLastSync, describeUnsent } from "./format";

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
