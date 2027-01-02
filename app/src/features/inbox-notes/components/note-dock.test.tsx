import { act, fireEvent, render, screen } from "@testing-library/react";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { BottomBar } from "@/components/bottom-bar/bottom-bar";
import { OverlayHost } from "@/components/ui/overlay-host";
import { UnsavedProvider } from "@/components/unsaved/unsaved-provider";
import { SendsProvider } from "@/testing/sends";
import { pressWhenReady } from "@/testing/press";
import { keepDraft, keptDrafts } from "@/lib/drafts/draft-file";
import { startReturn } from "@/lib/drafts/returning";
import { NoteDock } from "./note-dock";

const state = vi.hoisted(() => ({ create: vi.fn() }));

vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
}));

vi.mock("expo-router", () => ({
  router: { navigate: vi.fn(), back: vi.fn() },
  usePathname: () => "/inbox",
  useIsFocused: () => true,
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

vi.mock("@/stores/inbox-notes/mutations/use-create-note", () => ({
  useCreateNote: () => state.create,
}));
vi.mock("@/stores/tasks/mutations/use-capture-task", () => ({
  useCaptureTask: () => vi.fn(),
}));

const dock = () => (
  <GestureHandlerRootView>
    <OverlayHost>
      <UnsavedProvider>
        <SendsProvider>
          <BottomBar action={<NoteDock />} />
        </SendsProvider>
      </UnsavedProvider>
    </OverlayHost>
  </GestureHandlerRootView>
);

const show = () => render(dock());

function press(name: string) {
  fireEvent.click(screen.getByRole("button", { name }));
}

function body() {
  return screen.getByPlaceholderText<HTMLTextAreaElement>("Write a note");
}

function title() {
  return screen.getByPlaceholderText<HTMLInputElement>("A name for the note");
}

function type(field: HTMLElement, value: string) {
  fireEvent.change(field, { target: { value } });
}

async function finishMotion() {
  await act(() => new Promise<void>((resolve) => setTimeout(resolve, 320)));
}

beforeEach(() => {
  state.create.mockReset();
  state.create.mockResolvedValue(undefined);
});

describe("NoteDock", () => {
  it("brings back the title and the body, and saves nothing by itself", async () => {
    keepDraft({
      kind: "new-note",
      id: 1,
      place: "open",
      fields: { title: "Trip", body: "Pack socks" },
    });
    startReturn();
    show();

    expect(title().value).toBe("Trip");
    expect(body().value).toBe("Pack socks");
    expect(state.create).not.toHaveBeenCalled();
    press("save note");
    await finishMotion();

    expect(state.create).toHaveBeenCalledWith(
      { title: "Trip", body: "Pack socks" },
      expect.any(Date),
    );
    expect(keptDrafts()).toEqual([]);
  });

  it("keeps the text when the sheet closes, and opens it on Add only", async () => {
    show();
    press("add note");
    press("Add title");
    type(title(), "Trip");
    type(body(), "Pack socks");
    press("close note capture");
    await finishMotion();

    expect(startReturn()).toBeNull();
    press("add note");
    expect(title().value).toBe("Trip");
    expect(body().value).toBe("Pack socks");
  });

  it("keeps the text typed while the note before it saves", async () => {
    let land = () => {};
    state.create.mockReturnValueOnce(new Promise<void>((resolve) => (land = resolve)));
    show();
    press("add note");
    type(body(), "Pack socks");
    press("save note");
    await finishMotion();
    press("add note");
    type(body(), "Call mum");
    await act(async () => land());

    expect(body().value).toBe("Call mum");
  });

  it("keeps a failed note for Add after its toast is dismissed", async () => {
    state.create.mockRejectedValueOnce(new Error("create failed"));
    show();
    press("add note");
    type(body(), "Pack socks");
    press("save note");
    await finishMotion();
    await pressWhenReady("dismiss note failure");

    expect(startReturn()).toBeNull();
    press("add note");
    expect(body().value).toBe("Pack socks");
  });
});
