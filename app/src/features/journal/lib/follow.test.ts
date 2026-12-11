import { describe, expect, it } from "vitest";
import { growthScroll } from "./follow";

/**
 * The rule a content growth follows on the Journal page. A page the
 * reader has not touched lands at its end without moving; a written
 * line follows, and reduced motion turns that follow into a jump.
 */

describe("growthScroll", () => {
  it("lands an untouched page at its end without moving", () => {
    expect(growthScroll({ stick: true, line: false, reduced: false })).toBe(
      "jump",
    );
  });

  it("leaves a reader who scrolled up alone", () => {
    expect(growthScroll({ stick: false, line: false, reduced: false })).toBe(
      "none",
    );
    expect(growthScroll({ stick: false, line: true, reduced: false })).toBe(
      "none",
    );
  });

  it("slides as a written line grows the page", () => {
    expect(growthScroll({ stick: true, line: true, reduced: false })).toBe(
      "slide",
    );
  });

  it("jumps instead of sliding when the system asks for less motion", () => {
    expect(growthScroll({ stick: true, line: true, reduced: true })).toBe(
      "jump",
    );
    expect(growthScroll({ stick: true, line: false, reduced: true })).toBe(
      "jump",
    );
  });
});
