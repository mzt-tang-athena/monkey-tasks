import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

const turns = (count: number) =>
  act(async () => {
    for (let turn = 0; turn < count; turn += 1) {
      await new Promise((done) => setTimeout(done, 0));
    }
  });

afterEach(async () => {
  await turns(8);
});

const stalls: Record<string, (woken: Promise<void>) => Promise<unknown>> = {
  "an act": (woken) => act(() => woken),
  "an act that never ends": () => act(() => new Promise<void>(() => undefined)),
  "a wait": (woken) =>
    waitFor(async () => {
      await woken;
    }),
  "a promise of its own": (woken) => woken,
};

describe.each(Object.keys(stalls))("a case that times out in %s", (stall) => {
  const woken = Promise.withResolvers<void>();
  const seen: string[] = [];
  const pressed = vi.fn();
  const overlaps = vi.spyOn(console, "error");

  beforeAll(() => {
    overlaps.mockClear();
  });

  it.fails("fails", async () => {
    render(<button onClick={pressed}>the first case</button>);
    seen.push("stalled");
    await stalls[stall](woken.promise);
    seen.push("woke");
    fireEvent.click(screen.getByRole("button"));
    await turns(1);
    seen.push("went on");
  }, 50);

  it("leaves the next case its own screen and React", async () => {
    expect(document.body.textContent).toBe("");
    expect(globalThis).toHaveProperty("IS_REACT_ACT_ENVIRONMENT", true);
    woken.resolve();
    render(<button onClick={pressed}>the next case</button>);
    expect(screen.getByRole("button").textContent).toBe("the next case");
    await turns(8);

    expect(seen[0]).toBe("stalled");
    expect(seen).not.toContain("went on");
    expect(pressed).not.toHaveBeenCalled();
    expect(overlaps).not.toHaveBeenCalled();
  });

  it("leaves the case after that the same", () => {
    render(<p>still drawn</p>);
    expect(screen.getByText("still drawn")).toBeTruthy();
  });
});
