import { act, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { OverlayHost } from "@/components/ui/overlay-host";
import { CelebrationProvider } from "@/components/motion/celebration";
import { useProgress } from "@/lib/motion/progress";
import { fireLayout, setWindowSize } from "@/testing/layout";
import type { TaskEdit } from "@/types/task";
import type { Clash } from "../lib/clash";
import type { WriteState } from "../lib/session";
import { EditorSheet } from "./editor-sheet";

vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
}));

vi.mock("@/stores/references/use-references", () => ({
  useReferenceNotes: () => ({ notes: [], error: null }),
}));

vi.mock("react-native-keyboard-controller", async () => {
  const { useSharedValue } = await import("react-native-reanimated");
  return {
    useReanimatedKeyboardAnimation: () => ({
      height: useSharedValue(0),
      progress: useSharedValue(0),
    }),
    useKeyboardState: () => 0,
  };
});

const draft: TaskEdit = {
  name: "Call Mum",
  due: null,
  recurrence: null,
  list: null,
  reminders: [],
  alertWeight: "harsh",
  body: "",
};

/** The sheet under the same providers as the app. */
function Sheet({
  done,
  onToggle,
  initialPicker,
  held = draft,
  write = { kind: "idle" },
  clash,
}: {
  done: boolean;
  onToggle: () => void;
  initialPicker?: "due";
  held?: TaskEdit;
  write?: WriteState;
  clash?: Clash;
}) {
  const progress = useProgress(true, { ms: 220 });
  const nothing = () => {};
  return (
    <OverlayHost>
      <CelebrationProvider>
        <EditorSheet
          open
          progress={progress}
          initialPicker={initialPicker}
          draft={held}
          done={done}
          today={new Date(2026, 9, 26)}
          lists={["Main"]}
          write={write}
          clash={clash}
          onType={nothing}
          onChange={nothing}
          onRetry={nothing}
          onTakeTheirs={nothing}
          onClose={nothing}
          onDelete={nothing}
          onToggle={onToggle}
        />
      </CelebrationProvider>
    </OverlayHost>
  );
}

it("opens the task menu with one press of its button, and closes it with the next", () => {
  render(<Sheet done={false} onToggle={() => {}} />);
  const button = screen.getByRole("button", { name: "task menu" });
  fireEvent.click(button);
  expect(button.getAttribute("aria-expanded")).toBe("true");
  fireEvent.click(button);
  expect(button.getAttribute("aria-expanded")).toBe("false");
});

/** The z index of the nearest layer that sets one. */
function layerOf(element: HTMLElement): number {
  for (let at = element.parentElement; at != null; at = at.parentElement) {
    const z = window.getComputedStyle(at).zIndex;
    if (z !== "" && z !== "auto") {
      return Number(z);
    }
  }
  return 0;
}

/** Lets the burst's measure call and any state update land. */
const settle = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 60));
  });

describe("the editor sheet's tick", () => {
  it("plays one burst from its mark done", async () => {
    const onToggle = vi.fn();
    render(<Sheet done={false} onToggle={onToggle} />);

    fireEvent.click(screen.getByRole("button", { name: "mark done" }));

    expect(onToggle).toHaveBeenCalledTimes(1);
    expect(await screen.findByTestId("tick-burst")).toBeTruthy();
  });

  it("draws the burst over the sheet it came from", async () => {
    render(<Sheet done={false} onToggle={vi.fn()} />);
    const sheet = screen.getByRole("dialog", { name: "Task" });

    fireEvent.click(screen.getByRole("button", { name: "mark done" }));
    const burst = await screen.findByTestId("tick-burst");

    expect(layerOf(burst)).toBeGreaterThan(layerOf(sheet));
  });

  it("plays nothing when it reopens a done task", async () => {
    const onToggle = vi.fn();
    render(<Sheet done onToggle={onToggle} />);

    fireEvent.click(screen.getByRole("button", { name: "mark not done" }));
    await settle();

    expect(onToggle).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId("tick-burst")).toBeNull();
  });
});

describe("the editor sheet's first picker", () => {
  it("opens on the Due picker when the caller asks, as Pick a day does", async () => {
    render(<Sheet done={false} onToggle={vi.fn()} initialPicker="due" />);

    expect(await screen.findByRole("dialog", { name: "Due" })).toBeTruthy();
  });

  it("opens on the task alone otherwise", () => {
    render(<Sheet done={false} onToggle={vi.fn()} />);

    expect(screen.queryByRole("dialog", { name: "Due" })).toBeNull();
  });
});

describe("the editor sheet after a save that fails", () => {
  const failed: WriteState = { kind: "failed", reason: "failed", found: {}, at: 1 };
  const clash: Clash = { lines: ["This task changed after you opened it."], rows: [], canKeepMine: false };
  const show = (write: WriteState) => <Sheet done={false} onToggle={() => {}} write={write} />;

  it("goes back to the top, where the message is, each time", () => {
    const { rerender } = render(show({ kind: "idle" }));
    const sheet = screen.getByTestId("task-scroll");

    for (const at of [1, 2]) {
      sheet.scrollTop = 300;
      rerender(show({ kind: "writing" }));
      expect(sheet.scrollTop).toBe(300);
      rerender(show({ ...failed, at }));
      expect(screen.getByRole("alert").textContent).toContain("Not saved.");
      expect(sheet.scrollTop).toBe(0);
    }
  });

  it.each([
    ["reaches by keyboard a question too long to show at once", 2000, [0]],
    ["adds no stop for a question that shows in full", 100, []],
  ])("%s", (_what, height, stops) => {
    setWindowSize(400, 800);
    render(<Sheet done={false} onToggle={() => {}} write={failed} clash={clash} />);
    const question = screen.getByText("Not saved.").parentElement!;
    fireLayout(question, { x: 0, y: 0, width: 360, height });

    expect(screen.queryAllByRole("group", { name: "What changed" }).map(({ tabIndex }) => tabIndex)).toEqual(stops);
  });
});

describe("the editor sheet for an evergreen", () => {
  const evergreen: TaskEdit = { ...draft, kind: "[[series]]" };

  it("names the kind and offers no date, repeat, alerts or list", () => {
    render(<Sheet done={false} onToggle={() => {}} held={evergreen} />);

    expect(screen.getByRole("button", { name: /^change kind/ }).textContent).toContain(
      "Evergreen",
    );
    expect(screen.queryByRole("button", { name: "add due date" })).toBeNull();
    expect(screen.queryByRole("button", { name: "add repeat" })).toBeNull();
    expect(screen.queryByRole("button", { name: "add reminder" })).toBeNull();
    expect(screen.queryByRole("button", { name: /^change list/ })).toBeNull();
  });

  it("keeps all of them for a task", () => {
    render(<Sheet done={false} onToggle={() => {}} />);

    expect(screen.getByRole("button", { name: "add due date" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "add repeat" })).toBeTruthy();
    expect(screen.getByRole("button", { name: /^change list/ })).toBeTruthy();
  });
});
