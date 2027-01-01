import { describe, expect, it } from "vitest";
import { growthScroll } from "./follow";

const still = { atEnd: true, lineOpen: false, reducedMotion: false, turned: false };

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

  it("leaves the page where it is when the reader turns a fold at its end", () => {
    expect(growthScroll({ ...still, turned: true })).toBe("none");
  });

  it("follows a written line after a fold that changed no height", () => {
    expect(growthScroll({ ...still, turned: true, lineOpen: true })).toBe("slide");
  });
});
