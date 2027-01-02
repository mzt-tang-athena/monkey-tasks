import { describe, expect, it } from "vitest";
import { grewFromFold, growthScroll } from "./follow";

const still = { atEnd: true, lineOpen: false, reducedMotion: false, folded: false };

describe("growthScroll", () => {
  it("lands an untouched page at its end without moving", () => {
    expect(growthScroll(still)).toBe("jump");
  });

  it("leaves a reader who scrolled up alone", () => {
    expect(growthScroll({ ...still, atEnd: false })).toBe("none");
    expect(growthScroll({ ...still, atEnd: false, lineOpen: true })).toBe("none");
  });

  it("slides as a written line grows the page", () => {
    expect(growthScroll({ ...still, lineOpen: true })).toBe("slide");
  });

  it("jumps instead of sliding when the system asks for less motion", () => {
    expect(growthScroll({ ...still, lineOpen: true, reducedMotion: true })).toBe("jump");
    expect(growthScroll({ ...still, reducedMotion: true })).toBe("jump");
  });

  it("leaves the page where it is when a fold grows it, even under an open line", () => {
    expect(growthScroll({ ...still, folded: true })).toBe("none");
    expect(growthScroll({ ...still, folded: true, lineOpen: true })).toBe("none");
  });
});

describe("grewFromFold", () => {
  const now = { done: { timed: [], dateOnly: [] }, session: 1 };
  const later = { done: { timed: [], dateOnly: [] }, session: 1 };

  it("is no fold without a tap", () => {
    expect(grewFromFold(null, now)).toBe(false);
  });

  it("is the fold while the page holds what it held at the tap", () => {
    expect(grewFromFold({ ...now, overflowed: false }, now)).toBe(true);
  });

  it("is a new tick or a new line on a page the fold left short", () => {
    const tap = { ...now, overflowed: false };
    expect(grewFromFold(tap, later)).toBe(false);
    expect(grewFromFold(tap, { ...now, session: 2 })).toBe(false);
  });

  it("is the fold on a long page, where every fold changes the height", () => {
    expect(grewFromFold({ ...now, overflowed: true }, later)).toBe(true);
  });
});
