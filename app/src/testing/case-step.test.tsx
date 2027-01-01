import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useEffect } from "react";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  type RunnerTestSuite,
  TestRunner,
  vi,
} from "vitest";
import CaseRunner from "./case-runner";
import { asStep } from "./case-step";

const limit = 50;

const turn = () => new Promise<void>((done) => setTimeout(done, 0));
const turns = (count: number) =>
  act(async () => {
    for (let at = 0; at < count; at += 1) {
      await turn();
    }
  });

afterEach(async () => {
  await turns(8);
});

const stalls: Record<string, (woken: Promise<void>) => Promise<unknown>> = {
  "an act": (woken) => act(() => woken),
  "an act that never ends": () => act(() => new Promise<void>(() => undefined)),
  "an act inside another": (woken) =>
    act(async () => {
      await turn();
      await act(() => woken);
    }),
  "two acts side by side": (woken) => Promise.all([act(() => woken), act(() => woken)]),
  "an act next to an error": (woken) =>
    Promise.all([act(() => woken), Promise.reject(new Error("the other one failed"))]),
  "a wait": (woken) =>
    waitFor(async () => {
      await woken;
    }),
  "an act inside a wait": (woken) =>
    waitFor(async () => {
      await act(() => woken);
    }),
  "a promise of its own": (woken) => woken,
};

const shapes = [
  ...Object.keys(stalls).map((stall) => ({ place: "its body", stall })),
  ...["a beforeEach", "an afterEach"].flatMap((place) =>
    ["an act", "a promise of its own"].map((stall) => ({ place, stall })),
  ),
];

describe.each(shapes)("a case that stalls in $stall, in $place", ({ place, stall }) => {
  const woken = Promise.withResolvers<void>();
  const seen: string[] = [];
  const pressed = vi.fn();
  const overlaps = vi.spyOn(console, "error");
  const stallOnce = async () => {
    if (seen.length > 0) {
      return;
    }
    render(<button onClick={pressed}>the first case</button>);
    seen.push("stalled");
    await stalls[stall](woken.promise);
    seen.push("woke");
    fireEvent.click(screen.getByRole("button"));
    await turns(1);
    seen.push("went on");
  };

  beforeAll(() => {
    overlaps.mockClear();
  });

  if (place === "a beforeEach") {
    beforeEach(stallOnce, limit);
  }
  if (place === "an afterEach") {
    afterEach(stallOnce, limit);
  }

  it.fails("fails", async () => {
    if (place === "its body") {
      await stallOnce();
    }
  }, limit);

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

it("ends a step once its open act has closed", async () => {
  const failing = asStep(() => stalls["an act next to an error"](new Promise(() => undefined)));
  await failing().catch(() => undefined);
  render(<p>drawn</p>);
  expect(screen.getByText("drawn")).toBeTruthy();
});

describe("a page that a beforeAll drew", () => {
  beforeAll(() => {
    render(<p>too early</p>);
  });

  it("is gone before the first case", () => {
    expect(document.body.textContent).toBe("");
  });
});

describe("a page whose cleanup throws", () => {
  function Leaver() {
    useEffect(() => () => {
      throw new Error("the cleanup failed");
    }, []);
    return null;
  }

  it.fails("fails its own case", () => {
    localStorage.setItem("kept", "yes");
    render(<Leaver />);
  });

  it("leaves the next case an empty storage", () => {
    expect(localStorage.getItem("kept")).toBeNull();
  });
});

it("takes a file that failed to load, which has no hooks", async () => {
  const file = { mode: "skip", type: "suite" } as unknown as RunnerTestSuite;
  const runner: CaseRunner = Object.create(CaseRunner.prototype, { workerState: { value: {} } });
  await expect(runner.onBeforeRunSuite(file)).resolves.toBeUndefined();
});

describe.each(["beforeAll", "afterAll"] as const)("a stalled %s", (name) => {
  let stalled = false;
  const hook = () => (stalled ? act(() => new Promise<void>(() => undefined)) : undefined);

  beforeAll(hook, limit);
  afterAll(hook, limit);

  it("ends its open act", async ({ task }) => {
    const suite = task.suite!;
    stalled = true;
    await expect(TestRunner.getSuiteHooks(suite)[name][0](suite)).rejects.toThrow(
      "Hook timed out",
    );
    stalled = false;
    render(<p>drawn</p>);
    expect(screen.getByText("drawn")).toBeTruthy();
  });
});
