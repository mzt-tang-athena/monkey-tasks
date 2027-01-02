import * as React from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { NativeScrollEvent, NativeSyntheticEvent, ScrollViewProps } from "react-native";
import type { MotionScrollRef } from "@/components/motion/scroll-view";
import { dailyPath } from "@/lib/journal/daily-note";
import { createMemoryVault, type MemoryVault } from "@/lib/vault/adapters/memory";
import { resetLane } from "@/lib/vault/lane";
import type { TaskItem, WorkData } from "@/types/task";
import type { JournalPaper } from "./components/journal-paper";
import JournalScreen from "./journal-screen";

type Scroller = ScrollViewProps & { ref?: React.RefObject<MotionScrollRef | null> };

const DAY = "2026-12-25";
const VIEW = 600;

const held = vi.hoisted(() => ({
  vault: null as MemoryVault | null,
  tasks: [] as TaskItem[],
  keyboard: 0,
  blurEndsTheLine: true,
  scroller: null as Scroller | null,
  paper: null as React.ComponentProps<typeof JournalPaper> | null,
  scrollTo: vi.fn<MotionScrollRef["scrollTo"]>(),
  scrollToEnd: vi.fn<MotionScrollRef["scrollToEnd"]>(),
}));

vi.mock("@/lib/vault/vault-provider", async () => {
  const { MEMORY_ROOT: root } = await import("@/lib/vault/adapters/memory");
  return {
    useVault: () => ({ adapter: held.vault, root, booted: true, grant: async () => null }),
  };
});
vi.mock("expo-router", () => ({ useIsFocused: () => true }));
vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
vi.mock("react-native-keyboard-controller", () => ({
  useKeyboardState: (pick: (state: { height: number }) => number) =>
    pick({ height: held.keyboard }),
}));
vi.mock("@/components/motion/scroll-view", () => ({
  MotionScrollView: (props: Scroller) => {
    held.scroller = props;
    React.useImperativeHandle(props.ref, () => ({
      scrollTo: held.scrollTo,
      scrollToEnd: held.scrollToEnd,
    }));
    return <div>{props.children}</div>;
  },
}));
vi.mock("./components/journal-paper", async (load) => {
  const { JournalPaper: Paper } = await load<typeof import("./components/journal-paper")>();
  return {
    JournalPaper: (props: React.ComponentProps<typeof Paper>) => {
      held.paper = props;
      return <Paper {...props} onBlur={held.blurEndsTheLine ? props.onBlur : undefined} />;
    },
  };
});
vi.mock("@/components/bottom-bar/bottom-bar", () => ({ BottomBar: () => null }));
vi.mock("@/components/motion/tap-area", () => ({
  TapArea: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
vi.mock("@/components/motion/less-motion", () => ({ useLessMotion: () => true }));
vi.mock("@/hooks/use-task-editor", () => ({
  useTaskEditor: () => ({ open: () => undefined, showing: false }),
}));
vi.mock("@/stores/references/use-references", () => ({ useReferenceNotes: () => ({ notes: [] }) }));
vi.mock("@/stores/tasks/task-state", () => ({ useTaskList: () => held.tasks }));
vi.mock("./components/reference-sheet", () => ({ ReferenceSheet: () => null }));

const ticked = (...times: string[]) =>
  times.map(
    (time): TaskItem => ({
      id: time,
      uri: time,
      fileName: `${time}.md`,
      name: `Task ${time}`,
      text: "",
      body: "",
      data: {
        kind: "[[tasks]]",
        created: "2026-12-20",
        "alert weight": "quiet",
        completed: `${DAY}T${time}`,
      } as WorkData,
    }),
  );

const datedTicks = (count: number) =>
  ticked(...Array.from({ length: count }, (_, index) => `0${index}:00`)).map((task) => ({
    ...task,
    data: { ...task.data, completed: DAY } as WorkData,
  }));

const quick = ["10:00", "10:05", "10:10", "10:15"];

const grow = (height: number) => act(() => held.scroller?.onContentSizeChange?.(360, height));

const scrollBy = (y: number) =>
  act(() =>
    held.scroller?.onScroll?.({
      nativeEvent: { contentOffset: { x: 0, y } },
    } as NativeSyntheticEvent<NativeScrollEvent>),
  );

const note = () => held.vault?.hooks.read(dailyPath(DAY)) ?? "";

const fold = () => screen.getByRole("button", { name: /^10:00, / });

async function openPage(height: number) {
  held.vault = createMemoryVault({ [dailyPath(DAY)]: "9:00\n- breakfast\n" });
  const client = new QueryClient();
  const page = () => (
    <QueryClientProvider client={client}>
      <JournalScreen />
    </QueryClientProvider>
  );
  const { rerender } = render(page());
  await screen.findByText("breakfast");
  act(() =>
    held.scroller?.onLayout?.({
      nativeEvent: { layout: { x: 0, y: 0, width: 360, height: VIEW } },
    } as Parameters<NonNullable<ScrollViewProps["onLayout"]>>[0]),
  );
  grow(height);
  scrollBy(height - VIEW);
  held.scrollTo.mockClear();
  held.scrollToEnd.mockClear();
  return { redraw: () => rerender(page()) };
}

function typeLine(text: string) {
  fireEvent.click(screen.getByLabelText("Tap to write"));
  fireEvent.change(screen.getByLabelText("journal line"), { target: { value: text } });
}

beforeEach(() => {
  resetLane();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(`${DAY}T12:00:00`));
  held.tasks = ticked(...quick);
  held.keyboard = 0;
  held.blurEndsTheLine = true;
});

afterEach(() => {
  vi.useRealTimers();
});

it.each([
  ["a run", /^10:00, /],
  ["Done today", "Done today 4 tasks"],
])(
  "ends the open line and saves it once when you tap %s on a phone with a hardware keyboard",
  async (_, name) => {
    held.blurEndsTheLine = false;
    held.tasks = [...ticked(...quick), ...datedTicks(4)];
    await openPage(1000);
    typeLine("late lunch");
    fireEvent.click(screen.getByRole("button", { name }));
    await waitFor(() => expect(screen.queryByLabelText("journal line")).toBeNull());
    expect(note().match(/late lunch/g)).toHaveLength(1);
    expect(screen.getByRole("button", { name }).getAttribute("aria-expanded")).toBe("true");
  },
);

it("holds the page still when you tap a fold at its end while the line still saves", async () => {
  await openPage(1000);
  typeLine("late lunch");
  held.vault?.hooks.setLatency(200);
  fireEvent.click(fold());
  expect(screen.getByLabelText("journal line")).toBeTruthy();
  grow(1400);
  expect(held.scrollToEnd).not.toHaveBeenCalled();
  held.vault?.hooks.setLatency(0);
  await waitFor(() => expect(screen.queryByLabelText("journal line")).toBeNull());
  grow(1410);
  expect(held.scrollToEnd).not.toHaveBeenCalled();
});

it("takes the focus off the line at the tap, before the save lands", async () => {
  await openPage(1000);
  typeLine("late lunch");
  const field = screen.getByLabelText("journal line");
  expect(document.activeElement).toBe(field);
  held.vault?.hooks.setLatency(200);
  fireEvent.click(fold());
  expect(screen.getByLabelText("journal line")).toBe(field);
  expect(document.activeElement).not.toBe(field);
});

it("does not chase the field that an opening run pushes down, with the keyboard up", async () => {
  const { redraw } = await openPage(1000);
  typeLine("late lunch");
  held.keyboard = 300;
  redraw();
  act(() => held.paper?.onEditorLayout?.(400));
  expect(held.scrollTo).toHaveBeenCalled();
  held.scrollTo.mockClear();
  held.vault?.hooks.setLatency(200);
  fireEvent.click(fold());
  act(() => held.paper?.onEditorLayout?.(600));
  expect(held.scrollTo).not.toHaveBeenCalled();
});

it("brings the next line you tap clear of a keyboard that the fold tap has not closed yet", async () => {
  const { redraw } = await openPage(1000);
  typeLine("late lunch");
  held.keyboard = 300;
  redraw();
  fireEvent.click(fold());
  held.scrollTo.mockClear();
  fireEvent.click(screen.getByText("breakfast"));
  act(() => held.paper?.onEditorLayout?.(120));
  expect(held.scrollTo).toHaveBeenCalled();
});

it("follows its end again when you scroll back down after you open a run", async () => {
  await openPage(1000);
  fireEvent.click(fold());
  grow(1400);
  expect(held.scrollToEnd).not.toHaveBeenCalled();
  scrollBy(1400 - VIEW);
  grow(1460);
  expect(held.scrollToEnd).toHaveBeenCalledTimes(1);
});

it("follows its end again once ticks overflow a page that an open run had left short", async () => {
  const { redraw } = await openPage(VIEW);
  fireEvent.click(fold());
  held.tasks = ticked(...quick, "10:20", "10:25", "10:30");
  redraw();
  grow(VIEW + 120);
  expect(held.scrollToEnd).toHaveBeenCalledTimes(1);
});

it("follows a written line down a short page after an open run", async () => {
  await openPage(VIEW);
  fireEvent.click(fold());
  typeLine("late lunch");
  grow(VIEW + 120);
  expect(held.scrollToEnd).toHaveBeenCalledTimes(1);
});
