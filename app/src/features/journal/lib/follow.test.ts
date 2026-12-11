import { describe, expect, it } from "vitest";
import { growthScroll } from "./follow";

describe("growthScroll", () => {
  it("lands an untouched page at its end without moving", () => {
    expect(
      growthScroll({ atEnd: true, lineOpen: false, reducedMotion: false }),
    ).toBe("jump");
  });

  it("leaves a reader who scrolled up alone", () => {
    expect(
      growthScroll({ atEnd: false, lineOpen: false, reducedMotion: false }),
    ).toBe("none");
    expect(
      growthScroll({ atEnd: false, lineOpen: true, reducedMotion: false }),
    ).toBe("none");
  });

  it("slides as a written line grows the page", () => {
    expect(
      growthScroll({ atEnd: true, lineOpen: true, reducedMotion: false }),
    ).toBe("slide");
  });

  it("jumps instead of sliding when the system asks for less motion", () => {
    expect(
      growthScroll({ atEnd: true, lineOpen: true, reducedMotion: true }),
    ).toBe("jump");
    expect(
      growthScroll({ atEnd: true, lineOpen: false, reducedMotion: true }),
    ).toBe("jump");
  });
});
