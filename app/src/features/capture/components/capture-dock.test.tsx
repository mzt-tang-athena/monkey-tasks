import * as React from "react";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BackHandler, Platform, Text } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import type { CaptureTarget, ParsedCapture } from "@/types/task";
import { BottomBar } from "@/components/bottom-bar/bottom-bar";
import { OverlayHost } from "@/components/ui/overlay-host";
import { UnsavedProvider } from "@/components/unsaved/unsaved-provider";
import { pressWhenReady } from "@/testing/press";
import { keepDraft, keptDrafts, type CaptureFields } from "@/lib/drafts/draft-file";
import { startReturn } from "@/lib/drafts/returning";
import { SendsProvider } from "@/features/capture/sends-provider";
import { CaptureDock } from "./capture-dock";

// The dock reads the route, the safe area, the keyboard and the capture
// mutation. The test owns each of them.

const state = vi.hoisted(() => ({
  capture: vi.fn(),
  navigate: vi.fn(),
  focused: true,
}));

vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
}));

vi.mock("expo-router", () => ({
  router: { navigate: state.navigate, back: vi.fn() },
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
  useReferenceNotes: () => ({
    notes: [
      {
        name: "oatmeal",
        uri: "memory://vault/References/oatmeal.md",
        text: "---\ningredients:\n  - oats\n---\n\nRolled oats.\n",
        body: "\nRolled oats.\n",
        ingredients: ["oats"],
        categories: ["physical"],
        types: ["recipes"],
        food: true,
      },
    ],
    error: null,
  }),
}));

vi.mock("@/stores/tasks/mutations/use-capture-task", () => ({
  useCaptureTask: () => state.capture,
}));
vi.mock("@/stores/inbox-notes/mutations/use-create-note", () => ({
  useCreateNote: () => vi.fn(),
}));

const targets: CaptureTarget[] = [{ kind: "main" }, { kind: "list", name: "Work" }];

// Counts the screen's renders. The sheet's clock must not touch it.
const screenRender = vi.hoisted(() => vi.fn());

/** The screen the sheet draws over. */
function Behind() {
  screenRender();
  return <Text>screen content</Text>;
}

// The app's root wraps every screen in the gesture root, and the
// sheet's handle needs it on a phone.
function Screen() {
  return (
    <GestureHandlerRootView>
      <OverlayHost>
        <Behind />
        <UnsavedProvider>
          <SendsProvider>
            <BottomBar
              action={
                <CaptureDock
                  kind="capture-planner"
                  targets={targets}
                  defaultTargetIndex={1}
                  dueDay="2026-10-27"
                />
              }
            />
          </SendsProvider>
        </UnsavedProvider>
      </OverlayHost>
    </GestureHandlerRootView>
  );
}

const typed: CaptureFields = {
  text: "Buy milk",
  references: ["oatmeal"],
  target: { kind: "main" },
  day: "2026-10-27",
};

function returnTo(fields: CaptureFields) {
  keepDraft({ kind: "capture-planner", id: 1, place: "open", fields });
  startReturn();
  return render(<Screen />);
}

describe("a capture that a new activity or a kill cut short", () => {
  it("comes back open with its text, target and references", async () => {
    returnTo(typed);

    expect(field().value).toBe("Buy milk");
    expect(screen.getByRole("button", { name: "remove reference oatmeal" })).toBeTruthy();
    expect(state.capture).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "send task" }));
    await flush();

    expect(state.capture).toHaveBeenCalledWith(
      expect.objectContaining({ name: "Buy milk" }),
      { kind: "main" },
      "2026-10-27",
      ["oatmeal"],
      expect.any(Date),
    );
  });

  it("opens on the next start too, once the sheet has held", async () => {
    returnTo(typed);
    expect(keptDrafts()[0].place).toBe("hidden");

    await act(() => new Promise<void>((resolve) => setTimeout(resolve, 1050)));

    expect(startReturn()?.fields).toEqual(typed);
  });

  it("stays closed on the next start when the sheet goes before it held", async () => {
    returnTo(typed).unmount();
    await new Promise<void>((resolve) => setTimeout(resolve, 1050));

    expect(startReturn()).toBeNull();
    render(<Screen />);
    openSheet();
    expect(field().value).toBe("Buy milk");
  });

  it("falls back to the screen's target when its own is unreadable", () => {
    returnTo({ ...typed, target: null });

    expect(screen.getByRole("button", { name: "target list: Work" })).toBeTruthy();
  });
});

/** The sheet's exit plays on the clock; run it out. */
async function finishMotion() {
  await act(() => new Promise<void>((resolve) => setTimeout(resolve, 320)));
}

async function flush() {
  await act(async () => {
    await Promise.resolve();
  });
}

async function keptByAKill() {
  vi.resetModules();
  const next = await import("@/lib/drafts/draft-file");
  return next.keptDrafts().map(({ fields }) => "text" in fields && fields.text);
}

function openSheet() {
  fireEvent.click(screen.getByRole("button", { name: "add task" }));
}

function type(text: string) {
  fireEvent.change(screen.getByPlaceholderText("Add a task"), {
    target: { value: text },
  });
}

function field() {
  return screen.getByPlaceholderText<HTMLTextAreaElement>("Add a task");
}

/** An ancestor carries `inert`. */
function inert(element: HTMLElement): boolean {
  let node: HTMLElement | null = element;
  while (node != null) {
    if (node.hasAttribute("inert")) {
      return true;
    }
    node = node.parentElement;
  }
  return false;
}

describe("CaptureDock", () => {
  beforeEach(() => {
    state.capture.mockReset();
    state.capture.mockResolvedValue(undefined);
    state.focused = true;
    screenRender.mockClear();
  });

  it("opens a named dialog from the Add button", () => {
    render(<Screen />);
    expect(screen.queryByRole("dialog")).toBeNull();

    openSheet();

    expect(screen.getByRole("dialog", { name: "Add a task" })).toBeTruthy();
  });

  it("makes the screen content inert while the sheet shows", () => {
    render(<Screen />);
    openSheet();

    expect(inert(screen.getByText("screen content"))).toBe(true);
    expect(inert(screen.getByRole("dialog"))).toBe(false);
  });

  it("names the target pill with its current target", () => {
    render(<Screen />);
    openSheet();

    const pill = screen.getByRole("button", { name: "target list: Work" });
    fireEvent.click(pill);

    expect(screen.getByRole("button", { name: "target list: Main" })).toBeTruthy();
  });

  it("closes on a press on the scrim", async () => {
    render(<Screen />);
    openSheet();

    fireEvent.click(screen.getByRole("button", { name: "close capture" }));
    await finishMotion();

    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("a reopen during the exit keeps the sheet mounted and opens it", async () => {
    render(<Screen />);
    openSheet();
    await finishMotion();

    fireEvent.click(screen.getByRole("button", { name: "close capture" }));
    await act(() => new Promise<void>((resolve) => setTimeout(resolve, 80)));
    expect(screen.getByRole("dialog")).toBeTruthy();

    // The reversed run supersedes the exit, so its settle never
    // unmounts the sheet. The scrim still hides the bar from
    // assistive tech, so the tap is found by its label.
    fireEvent.click(document.querySelector('[aria-label="add task"]')!);
    await finishMotion();

    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(screen.getByPlaceholderText("Add a task")).toBeTruthy();
    expect(screen.getByRole("dialog").closest('[aria-hidden="true"]')).toBeNull();
  });

  it("leaves the scrim out of the overlay host once the sheet closes", async () => {
    render(<Screen />);
    openSheet();
    expect(screen.getByRole("button", { name: "close capture" })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "close capture" }));
    await finishMotion();

    expect(screen.queryByRole("button", { name: "close capture" })).toBeNull();
    expect(
      screen.getByText("screen content").closest('[aria-hidden="true"]'),
    ).toBeNull();
  });

  it("opening and closing the sheet renders the screen behind it no times", async () => {
    render(<Screen />);
    expect(screenRender).toHaveBeenCalledTimes(1);

    openSheet();
    await finishMotion();
    fireEvent.click(screen.getByRole("button", { name: "close capture" }));
    await finishMotion();

    expect(screenRender).toHaveBeenCalledTimes(1);
  });

  describe("on Android", () => {
    const os = Platform.OS;
    let back: ((event: never) => boolean | null | undefined) | null = null;

    beforeEach(() => {
      (Platform as { OS: string }).OS = "android";
      vi.spyOn(BackHandler, "addEventListener").mockImplementation(
        (_event, handler) => {
          back = handler;
          return { remove: () => (back = null) };
        },
      );
      vi.spyOn(console, "warn").mockImplementation(() => undefined);
    });
    afterEach(() => {
      (Platform as { OS: string }).OS = os;
      vi.restoreAllMocks();
    });

    it("closes on the back button, and the screen stays", async () => {
      render(<Screen />);
      openSheet();

      let handled: boolean | null | undefined;
      act(() => {
        handled = back?.(undefined as never);
      });
      await finishMotion();

      // The press is taken, so the router never sees it.
      expect(handled).toBe(true);
      expect(screen.queryByRole("dialog")).toBeNull();
      expect(screen.getByText("screen content")).toBeTruthy();
    });

    it("lets the back button through while the sheet is shut", () => {
      render(<Screen />);

      expect(back).toBeNull();
    });
  });

  it("links a reference for a list target and sends it as one more line", async () => {
    render(<Screen />);
    openSheet();

    // The link is offered for a list target, and not for Main.
    expect(
      screen.getByRole("button", { name: "link a reference" }),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "target list: Work" }));
    expect(
      screen.queryByRole("button", { name: "link a reference" }),
    ).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "target list: Main" }));

    fireEvent.click(screen.getByRole("button", { name: "link a reference" }));
    expect(screen.getByRole("dialog", { name: "Reference" })).toBeTruthy();
    fireEvent.change(screen.getByRole("textbox", { name: "Find a reference" }), {
      target: { value: "oats" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: "oatmeal, physical, recipes" }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Done" }));

    expect(
      screen.getByRole("button", { name: "remove reference oatmeal" }),
    ).toBeTruthy();

    type("Buy oats");
    fireEvent.click(screen.getByRole("button", { name: "send task" }));
    await flush();
    await finishMotion();

    expect(state.capture).toHaveBeenCalledTimes(1);
    const [, , , references] = state.capture.mock.calls[0] as [
      ParsedCapture,
      CaptureTarget,
      string,
      string[],
    ];
    expect(references).toEqual(["oatmeal"]);
  });

  it("sends the draft to the target and the due day, then closes", async () => {    render(<Screen />);
    openSheet();
    type("Buy milk");

    fireEvent.click(screen.getByRole("button", { name: "send task" }));
    await flush();
    await finishMotion();

    expect(state.capture).toHaveBeenCalledTimes(1);
    const [parsed, target, due] = state.capture.mock.calls[0] as [
      ParsedCapture,
      CaptureTarget,
      string,
    ];
    expect(parsed.name).toBe("Buy milk");
    expect(target).toEqual({ kind: "list", name: "Work" });
    expect(due).toBe("2026-10-27");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("reports a failed write in a toast, and Retry sends the same draft", async () => {
    state.capture.mockRejectedValueOnce(new Error("create failed: Buy milk.md"));
    render(<Screen />);
    openSheet();
    type("Buy milk");

    fireEvent.click(screen.getByRole("button", { name: "send task" }));
    await flush();
    await finishMotion();

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByRole("alert").textContent).toContain(
      "create failed: Buy milk.md",
    );

    await pressWhenReady("retry capture");
    await flush();

    expect(state.capture).toHaveBeenCalledTimes(2);
    expect(state.capture.mock.calls[1]).toEqual(state.capture.mock.calls[0]);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("keeps the toast when another tab takes focus", async () => {
    state.capture.mockRejectedValueOnce(new Error("create failed: Buy milk.md"));
    const view = render(<Screen />);
    openSheet();
    type("Buy milk");
    fireEvent.click(screen.getByRole("button", { name: "send task" }));
    await flush();
    await finishMotion();
    expect(screen.getByRole("alert")).toBeTruthy();

    state.focused = false;
    view.rerender(<Screen />);
    expect(screen.getByRole("alert").textContent).toContain(
      "create failed: Buy milk.md",
    );
  });

  it("closes the sheet when its tab loses focus", async () => {
    const view = render(<Screen />);
    openSheet();
    type("Buy milk");
    expect(screen.getByRole("dialog")).toBeTruthy();

    state.focused = false;
    view.rerender(<Screen />);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(
      screen.getByText("screen content").closest('[aria-hidden="true"]'),
    ).toBeNull();

    // Back on the tab, the sheet stays closed.
    state.focused = true;
    view.rerender(<Screen />);
    await finishMotion();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("keeps the draft file until the save lands", async () => {
    let land = () => {};
    state.capture.mockReturnValueOnce(new Promise<void>((resolve) => (land = resolve)));
    render(<Screen />);
    openSheet();
    type("Buy milk");
    fireEvent.click(screen.getByRole("button", { name: "send task" }));
    await flush();

    expect(state.capture).toHaveBeenCalledTimes(1);
    expect(await keptByAKill()).toEqual(["Buy milk"]);
    land();
    await flush();

    expect(await keptByAKill()).toEqual([]);
  });

  it("keeps the draft file of a save that failed until Retry saves it", async () => {
    state.capture.mockRejectedValueOnce(new Error("create failed: Buy milk.md"));
    render(<Screen />);
    openSheet();
    type("Buy milk");
    fireEvent.click(screen.getByRole("button", { name: "send task" }));
    await flush();

    expect(await keptByAKill()).toEqual(["Buy milk"]);
    await finishMotion();
    await pressWhenReady("retry capture");
    await flush();

    expect(await keptByAKill()).toEqual([]);
  });

  it("saves once when Retry is tapped twice", async () => {
    let land = () => {};
    state.capture.mockRejectedValueOnce(new Error("create failed: Buy milk.md"));
    state.capture.mockReturnValueOnce(new Promise<void>((resolve) => (land = resolve)));
    render(<Screen />);
    openSheet();
    type("Buy milk");
    fireEvent.click(screen.getByRole("button", { name: "send task" }));
    await flush();
    await finishMotion();
    const retry = screen.getByRole("button", { name: "retry capture" });
    await pressWhenReady("retry capture");
    fireEvent.click(retry);
    await flush();

    expect(state.capture).toHaveBeenCalledTimes(2);
    land();
    await flush();
  });

  it("shows the text of a failed capture again on Add", async () => {
    state.capture.mockRejectedValueOnce(new Error("create failed: Buy milk.md"));
    render(<Screen />);
    openSheet();
    type("Buy milk");
    fireEvent.click(screen.getByRole("button", { name: "send task" }));
    await flush();
    await finishMotion();

    openSheet();

    expect(field().value).toBe("Buy milk");
  });

  it("keeps the text typed while the capture before it lands", async () => {
    let land = () => {};
    state.capture.mockReturnValueOnce(new Promise<void>((resolve) => (land = resolve)));
    render(<Screen />);
    openSheet();
    type("Buy milk");
    fireEvent.click(screen.getByRole("button", { name: "send task" }));
    await finishMotion();

    openSheet();
    expect(field().value).toBe("");
    type("Call mum");
    land();
    await flush();

    expect(field().value).toBe("Call mum");
  });

  it("keeps the text when a tap outside closes the sheet", async () => {
    render(<Screen />);
    openSheet();
    type("Buy milk");
    fireEvent.click(screen.getByRole("button", { name: "close capture" }));
    await finishMotion();

    openSheet();

    expect(field().value).toBe("Buy milk");
  });

  it("forgets text the user emptied", async () => {
    render(<Screen />);
    openSheet();
    type("Buy milk");
    type("");

    expect(keptDrafts()).toEqual([]);
  });

  it("forgets a capture once it is saved", async () => {
    render(<Screen />);
    openSheet();
    type("Buy milk");
    expect(keptDrafts()).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "send task" }));
    await flush();

    expect(keptDrafts()).toEqual([]);
  });

  it("dismisses the toast", async () => {
    state.capture.mockRejectedValueOnce(new Error("create failed: Buy milk.md"));
    render(<Screen />);
    openSheet();
    type("Buy milk");
    fireEvent.click(screen.getByRole("button", { name: "send task" }));
    await flush();
    await finishMotion();

    await pressWhenReady("dismiss capture failure");

    expect(screen.queryByRole("alert")).toBeNull();
  });
});
