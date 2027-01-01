import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { TaskFrontmatter } from "@mzt-tang-athena/schemas";
import { PlanDrag } from "@/features/planner/lib/plan-drag";
import { TestPlannerList } from "@/features/planner/testing/test-planner-list";
import { OverdueGroup } from "@/features/planner/components/day/overdue-group";
import { TimelinePane } from "@/features/planner/components/day/timeline-pane";
import { TaskListSection } from "@/features/planner/components/task-list-section";
import { EditorSheet } from "@/features/task-editor/components/editor-sheet";
import { CelebrationProvider } from "@/components/motion/celebration";
import { OverlayHost } from "@/components/ui/overlay-host";
import { TaskRow } from "@/components/task-row";
import { useProgress } from "@/lib/motion/progress";
import { saveSetting } from "@/lib/settings";
import { tickFeedbackStub as phone } from "@/testing/tick-feedback-stub";
import type { TaskEdit, TaskItem } from "@/types/task";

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

const name = "Buy milk";
const today = new Date(2026, 9, 26);
const completed = "2026-10-25T10:00:00";
const nothing = () => undefined;

function task(extra: Partial<TaskFrontmatter> = {}): TaskItem {
  const uri = `content://vault/Tasks/${name}.md`;
  return {
    id: uri,
    uri,
    fileName: `${name}.md`,
    name,
    text: "",
    data: {
      kind: "[[tasks]]",
      created: "2026-10-20",
      "alert weight": "harsh",
      ...extra,
    },
    body: "",
  };
}

type Toggle = (task: TaskItem) => void;

function Planner({ toggle, children }: { toggle: Toggle; children: React.ReactNode }) {
  return (
    <TestPlannerList value={{ toggle }}>
      <PlanDrag.Root onDrop={nothing} renderGhost={() => null}>
        {children}
      </PlanDrag.Root>
    </TestPlannerList>
  );
}

function Editor({
  done,
  toggle,
  deed = {},
}: {
  done: boolean;
  toggle: Toggle;
  deed?: Pick<TaskEdit, "kind" | "status">;
}) {
  const progress = useProgress(true, { ms: 220 });
  return (
    <EditorSheet
      open
      progress={progress}
      draft={{
        name,
        due: null,
        recurrence: null,
        list: null,
        reminders: [],
        alertWeight: "harsh",
        body: "",
        ...deed,
      }}
      done={done}
      today={today}
      lists={["Main"]}
      write={{ kind: "idle" }}
      onType={nothing}
      onChange={nothing}
      onRetry={nothing}
      onTakeTheirs={nothing}
      onClose={nothing}
      onDelete={nothing}
      onToggle={() => toggle(task())}
    />
  );
}

const circle = () => screen.getByRole("checkbox", { name });
const due = "2026-10-26T09:00";

const surfaces = [
  {
    surface: "a Lists row",
    draw: (done: boolean, toggle: Toggle) => (
      <TaskRow task={task(done ? { completed } : {})} onToggle={toggle} />
    ),
    control: circle,
  },
  {
    surface: "a Planner day row",
    draw: (done: boolean, toggle: Toggle) => (
      <Planner toggle={toggle}>
        <TaskListSection
          mode="day"
          day={today}
          tasks={[task(done ? { completed } : {})]}
          emptyLabel="Nothing"
        />
      </Planner>
    ),
    control: circle,
  },
  {
    surface: "a Planner overdue row",
    draw: (done: boolean, toggle: Toggle) => (
      <Planner toggle={toggle}>
        <OverdueGroup tasks={[task(done ? { completed } : {})]} />
      </Planner>
    ),
    control: circle,
  },
  {
    surface: "a Planner week list row",
    draw: (done: boolean, toggle: Toggle) => (
      <Planner toggle={toggle}>
        <TaskListSection
          mode="week"
          day={today}
          tasks={[task(done ? { completed } : {})]}
          emptyLabel="Nothing"
        />
      </Planner>
    ),
    control: circle,
  },
  {
    surface: "a Planner month list row",
    draw: (done: boolean, toggle: Toggle) => (
      <Planner toggle={toggle}>
        <TaskListSection
          mode="month"
          day={today}
          tasks={[task(done ? { completed } : {})]}
          emptyLabel="Nothing"
        />
      </Planner>
    ),
    control: circle,
  },
  {
    surface: "a Planner timeline chip",
    draw: (done: boolean, toggle: Toggle) => (
      <Planner toggle={toggle}>
        <TimelinePane
          tasks={[task(done ? { due, completed } : { due })]}
          isToday
          now={new Date(2026, 9, 26, 9, 5)}
        />
      </Planner>
    ),
    control: circle,
  },
  {
    surface: "the editor sheet",
    draw: (done: boolean, toggle: Toggle) => <Editor done={done} toggle={toggle} />,
    control: () => screen.getByRole("button", { name: /^mark (not )?done$/ }),
  },
];

const inApp = (surface: React.ReactNode) => (
  <OverlayHost>
    <CelebrationProvider>{surface}</CelebrationProvider>
  </OverlayHost>
);

beforeEach(() => {
  globalThis.localStorage.clear();
  vi.resetAllMocks();
});

describe.each(surfaces)("$surface", ({ draw, control }) => {
  it("buzzes once and sounds once when its tick marks the task done", () => {
    const toggle = vi.fn();
    render(inApp(draw(false, toggle)));

    fireEvent.click(control());

    expect(toggle).toHaveBeenCalledTimes(1);
    expect(phone.buzz).toHaveBeenCalledTimes(1);
    expect(phone.playSound.mock.calls).toEqual([["tick_wood"]]);
  });

  it("stays still and silent when its tick reopens the task", () => {
    const toggle = vi.fn();
    render(inApp(draw(true, toggle)));

    fireEvent.click(control());

    expect(toggle).toHaveBeenCalledTimes(1);
    expect(phone.buzz).not.toHaveBeenCalled();
    expect(phone.playSound).not.toHaveBeenCalled();
  });

  it("stays still and silent when a sync marks the task done", () => {
    const toggle = vi.fn();
    const { rerender } = render(inApp(draw(false, toggle)));

    rerender(inApp(draw(true, toggle)));

    expect(phone.buzz).not.toHaveBeenCalled();
    expect(phone.playSound).not.toHaveBeenCalled();
  });
});

describe("the editor sheet's Status picker", () => {
  const pick = (status: string, toggle: Toggle) => {
    const deed = { kind: "[[deeds]]", status: "[[active]]" } as const;
    render(inApp(<Editor done={false} toggle={toggle} deed={deed} />));
    fireEvent.click(screen.getByRole("button", { name: /^change status/ }));
    fireEvent.click(screen.getByRole("button", { name: status }));
  };

  it("buzzes once and sounds once when Done is picked", () => {
    const toggle = vi.fn();

    pick("Done", toggle);

    expect(toggle).toHaveBeenCalledTimes(1);
    expect(phone.buzz).toHaveBeenCalledTimes(1);
    expect(phone.playSound.mock.calls).toEqual([["tick_wood"]]);
  });

  it("stays still and silent when another status is picked", () => {
    const toggle = vi.fn();

    pick("Someday", toggle);

    expect(toggle).not.toHaveBeenCalled();
    expect(phone.buzz).not.toHaveBeenCalled();
    expect(phone.playSound).not.toHaveBeenCalled();
  });
});

describe("the tick sound setting", () => {
  const open = () => render(inApp(<TaskRow task={task()} onToggle={nothing} />));

  it.each([
    ["wood", "tick_wood"],
    ["drop", "tick_drop"],
    ["chime", "tick_chime"],
  ] as const)("%s plays its own file, loaded before the tick", (sound, file) => {
    saveSetting("tickSound", sound);

    open();
    expect(phone.loadSounds.mock.calls.flat(2)).toContain(file);

    fireEvent.click(circle());
    expect(phone.playSound.mock.calls).toEqual([[file]]);
  });

  it("off plays no sound and still buzzes", () => {
    saveSetting("tickSound", "off");
    open();

    fireEvent.click(circle());

    expect(phone.playSound).not.toHaveBeenCalled();
    expect(phone.buzz).toHaveBeenCalledTimes(1);
  });
});

describe("a phone that cannot play", () => {
  const broken = () => {
    throw new Error("no player");
  };

  it("still ticks the task and draws the burst", async () => {
    phone.loadSounds.mockImplementation(broken);
    phone.buzz.mockImplementation(broken);
    phone.playSound.mockImplementation(broken);
    const toggle = vi.fn();
    render(inApp(<TaskRow task={task()} onToggle={toggle} />));

    fireEvent.click(circle());

    expect(toggle).toHaveBeenCalledTimes(1);
    expect(await screen.findByTestId("tick-burst")).toBeTruthy();
  });

  it("still sounds when only the vibration fails", () => {
    phone.buzz.mockImplementation(broken);
    render(inApp(<TaskRow task={task()} onToggle={nothing} />));

    fireEvent.click(circle());

    expect(phone.playSound).toHaveBeenCalledTimes(1);
  });
});
