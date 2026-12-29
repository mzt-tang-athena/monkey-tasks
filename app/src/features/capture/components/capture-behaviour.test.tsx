import * as React from "react";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import type { CaptureTarget, ParsedCapture } from "@/types/task";
import { BottomBar } from "@/components/bottom-bar/bottom-bar";
import { OverlayHost } from "@/components/ui/overlay-host";
import { UnsavedProvider } from "@/components/unsaved/unsaved-provider";
import { pressWhenReady } from "@/testing/press";
import { requestCapture } from "@/lib/capture-request";
import { SendsProvider } from "@/features/capture/sends-provider";
import { CaptureDock } from "./capture-dock";

const state = vi.hoisted(() => ({ capture: vi.fn(), focused: true }));
const oatmeal = vi.hoisted(() => ({
  name: "oatmeal",
  uri: "memory://vault/References/oatmeal.md",
  text: "",
  body: "",
  ingredients: ["oats"],
  categories: ["physical"],
  types: ["recipes"],
  food: true,
}));

vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
}));
vi.mock("expo-router", () => ({
  router: { navigate: vi.fn(), back: vi.fn() },
  usePathname: () => "/",
  useIsFocused: () => state.focused,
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

vi.mock("@/stores/references/use-references", () => ({
  useReferenceNotes: () => ({ notes: [oatmeal], error: null }),
}));
vi.mock("@/stores/tasks/mutations/use-capture-task", () => ({
  useCaptureTask: () => state.capture,
}));
vi.mock("@/stores/inbox-notes/mutations/use-create-note", () => ({
  useCreateNote: () => vi.fn(),
}));

const list = (name: string): CaptureTarget => ({ kind: "list", name });
const targets: CaptureTarget[] = [{ kind: "main" }, list("Finance"), list("Work")];

const kinds = [
  { kind: "capture-lists", tab: "Lists", day: undefined },
  { kind: "capture-planner", tab: "the Planner", day: "2026-10-27" },
] as const;
type Shown = { kind: (typeof kinds)[number]["kind"]; index: number; day?: string };

let shown: Shown;
let view: ReturnType<typeof render>;

function Screen({ kind, index, day }: Shown) {
  return (
    <GestureHandlerRootView>
      <OverlayHost>
        <UnsavedProvider>
          <SendsProvider>
            <BottomBar
              action={
                <CaptureDock kind={kind} targets={targets} defaultTargetIndex={index} dueDay={day} />
              }
            />
          </SendsProvider>
        </UnsavedProvider>
      </OverlayHost>
    </GestureHandlerRootView>
  );
}

function start(first: Shown) {
  shown = first;
  view = render(<Screen {...shown} />);
}

function show(next: Partial<Shown>) {
  shown = { ...shown, ...next };
  view.rerender(<Screen {...shown} />);
}

const tap = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const field = () => screen.getByPlaceholderText<HTMLTextAreaElement>("Add a task");
const type = (value: string) => fireEvent.change(field(), { target: { value } });
const pill = () =>
  screen
    .getByRole("button", { name: /^target list: / })
    .getAttribute("aria-label")
    ?.replace("target list: ", "");
const settle = (ms: number) =>
  act(() => new Promise<void>((resolve) => setTimeout(resolve, ms)));

async function sendOne(text: string) {
  type(text);
  tap("send task");
  await settle(320);
}

async function add(text: string) {
  tap("add task");
  await sendOne(text);
}

async function pickFinance() {
  tap("add task");
  tap("target list: Main");
}

async function close() {
  tap("close capture");
  await settle(320);
}

const filed = () =>
  state.capture.mock.calls.map(([parsed, target, day]) => [
    (parsed as ParsedCapture).name,
    "name" in target ? target.name : "Main",
    day,
  ]);

beforeEach(() => {
  localStorage.clear();
  state.focused = true;

  state.capture.mockReset().mockResolvedValue(undefined);
});

describe.each(kinds)("capture on $tab", ({ kind, day }) => {
  beforeEach(() => start({ kind, index: 0, day }));

  it("starts blank, on the screen's list, with nothing to send", () => {
    tap("add task");

    expect(field().value).toBe("");
    expect(pill()).toBe("Main");
    tap("send task");
    expect(state.capture).not.toHaveBeenCalled();
  });

  it("follows the screen when its list changes", async () => {
    show({ index: 2 });
    await add("One");

    expect(filed()).toEqual([["One", "Work", day]]);
  });

  it("uses the first list when the screen's list is not one of them", async () => {
    show({ index: 9 });
    await add("One");

    expect(filed()).toEqual([["One", "Main", day]]);
  });

  it("moves the pill one list a tap, and round to the first", () => {
    tap("add task");
    const seen = [pill()];
    for (let taps = 0; taps < 3; taps += 1) {
      tap(/^target list: /);
      seen.push(pill());
    }

    expect(seen).toEqual(["Main", "Finance", "Work", "Main"]);
  });

  it("files three captures in a row to the list picked for the first", async () => {
    await pickFinance();
    await sendOne("One");
    await add("Two");
    await add("Three");

    expect(filed()).toEqual([
      ["One", "Finance", day],
      ["Two", "Finance", day],
      ["Three", "Finance", day],
    ]);
  });

  it("holds a pick over an empty close and reopen", async () => {
    await pickFinance();
    await close();
    tap("add task");
    expect(pill()).toBe("Finance");
    await close();
    await add("One");

    expect(filed()).toEqual([["One", "Finance", day]]);
  });

  it("ends a pick when the screen's list changes, and does not bring it back", async () => {
    await pickFinance();
    await sendOne("One");
    show({ index: 2 });
    await add("Two");
    show({ index: 0 });
    await add("Three");

    expect(filed()).toEqual([
      ["One", "Finance", day],
      ["Two", "Work", day],
      ["Three", "Main", day],
    ]);
  });

  it("holds a pick when the user leaves the tab and comes back", async () => {
    await pickFinance();
    state.focused = false;
    show({});
    state.focused = true;
    show({});
    await add("One");

    expect(filed()).toEqual([["One", "Finance", day]]);
  });

  it("holds a pick after a failed save and its Retry", async () => {
    state.capture.mockRejectedValueOnce(new Error("no space"));
    await pickFinance();
    await sendOne("One");
    await pressWhenReady("retry capture");
    await settle(0);
    await add("Two");

    expect(filed()).toEqual([
      ["One", "Finance", day],
      ["One", "Finance", day],
      ["Two", "Finance", day],
    ]);
  });

  it("opens blank for the next capture while the last one saves, on the same pick", async () => {
    let land = () => {};
    state.capture.mockReturnValueOnce(new Promise<void>((resolve) => (land = resolve)));
    await pickFinance();
    await sendOne("One");
    tap("add task");

    expect(field().value).toBe("");
    expect(pill()).toBe("Finance");
    land();
    await settle(0);
    expect(pill()).toBe("Finance");
  });

  it("starts the next capture with no references", async () => {
    await pickFinance();
    tap("link a reference");
    fireEvent.change(screen.getByRole("textbox", { name: "Find a reference" }), {
      target: { value: "oats" },
    });
    tap(/^oatmeal/);
    tap("Done");
    await sendOne("One");
    await add("Two");

    expect(state.capture.mock.calls.map((call) => call[3])).toEqual([["oatmeal"], []]);
  });

  it("opens without the reference picker that a change of tab closed", async () => {
    await pickFinance();
    tap("link a reference");
    state.focused = false;
    show({});
    state.focused = true;
    show({});
    tap("add task");

    expect(screen.getByRole("dialog", { name: "Add a task" })).toBeTruthy();
    expect(screen.queryByRole("dialog", { name: "Reference" })).toBeNull();
  });

  it("reports a save that throws at once", async () => {
    state.capture.mockImplementationOnce(() => {
      throw new Error("no vault");
    });
    await add("One");

    expect(screen.getByRole("alert").textContent).toContain("no vault");
  });

  it("opens from the command pane, and tells an old failure again after it", async () => {
    state.capture.mockRejectedValueOnce(new Error("no space"));
    await add("One");
    expect(screen.getByRole("alert")).toBeTruthy();
    act(() => requestCapture());

    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByRole("dialog", { name: "Add a task" })).toBeTruthy();
    expect(field().value).toBe("One");
    await close();
    expect(screen.getByRole("alert").textContent).toContain("no space");
  });
});

describe("capture on the Planner", () => {
  it("gives the day on screen as it is sent, and holds a pick over days", async () => {
    start({ kind: "capture-planner", index: 0, day: "2026-10-27" });
    await pickFinance();
    await sendOne("One");
    show({ day: "2026-10-28" });
    await add("Two");

    expect(filed()).toEqual([
      ["One", "Finance", "2026-10-27"],
      ["Two", "Finance", "2026-10-28"],
    ]);
  });

  it.each(["on the same run", "after a restart"])(
    "Retry files it on the day it was sent for, after Add opened on another day, %s",
    async (when) => {
      start({ kind: "capture-planner", index: 0, day: "2026-10-27" });
      state.capture.mockRejectedValueOnce(new Error("no space"));
      await add("One");
      show({ day: "2026-10-28", index: 2 });
      tap("add task");
      expect(field().value).toBe("One");
      await close();
      if (when === "after a restart") {
        view.unmount();
        start({ kind: "capture-planner", index: 2, day: "2026-10-28" });
      }
      await pressWhenReady("retry capture");
      await settle(0);

      expect(filed()).toEqual([
        ["One", "Main", "2026-10-27"],
        ["One", "Main", "2026-10-27"],
      ]);
      expect(screen.queryByRole("alert")).toBeNull();
    },
  );

  it("Send in the sheet files the failed text for the day on screen, and ends its message", async () => {
    start({ kind: "capture-planner", index: 0, day: "2026-10-27" });
    state.capture.mockRejectedValueOnce(new Error("no space"));
    await add("One");
    show({ day: "2026-10-28" });
    tap("add task");
    tap("target list: Main");
    tap("send task");
    await settle(320);

    expect(filed()).toEqual([
      ["One", "Main", "2026-10-27"],
      ["One", "Finance", "2026-10-28"],
    ]);
    expect(screen.queryByRole("alert")).toBeNull();
    tap("add task");
    expect(field().value).toBe("");
  });
});
