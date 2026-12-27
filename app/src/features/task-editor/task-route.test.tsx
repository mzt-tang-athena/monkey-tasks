import { render } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { TaskEditorContext } from "@/hooks/use-task-editor";
import { openTask } from "@/lib/task-route";
import { androidUri, AWKWARD_NAMES, Routed } from "@/testing/routed";
import type { TaskItem } from "@/types/task";
import TaskEditorScreen from "./task-editor-screen";

const state = vi.hoisted(() => ({
  tasks: [] as TaskItem[],
  pushed: [] as string[],
}));

vi.mock("expo-router", async () => ({
  ...(await import("@/testing/routed")).routerHooks,
  router: {
    push: (href: string) => state.pushed.push(href),
    canGoBack: () => true,
    back: () => {},
    replace: () => {},
  },
  Stack: { Screen: () => null },
}));
vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
}));
vi.mock("@/stores/tasks/task-state", () => ({
  useTaskList: () => state.tasks,
  useStoreMeta: () => ({ status: "ready" }),
}));

function taskAt(name: string): TaskItem {
  const uri = androidUri(`Tasks/${name}.md`);
  return {
    id: uri,
    uri,
    fileName: `${name}.md`,
    name,
    text: "",
    data: { kind: "[[tasks]]", created: "2026-10-20", "alert weight": "quiet" },
    body: "",
  };
}

function openedBy(path: string): string[] {
  const opened: string[] = [];
  render(
    <Routed path={path}>
      <TaskEditorContext.Provider
        value={{ open: (taskId) => opened.push(taskId), showing: false }}
      >
        <TaskEditorScreen />
      </TaskEditorContext.Provider>
    </Routed>,
  );
  return opened;
}

beforeEach(() => {
  state.tasks = [];
  state.pushed = [];
});

describe("the task route", () => {
  it.each(AWKWARD_NAMES)("a reminder tap on %s opens that task", (name) => {
    const task = taskAt(name);
    state.tasks = [task];
    openTask(task.uri, { picker: "due" });

    expect(openedBy(state.pushed[0])).toEqual([task.id]);
  });

  it.each(AWKWARD_NAMES)("an older link form for %s still opens it", (name) => {
    const task = taskAt(name);
    state.tasks = [task];
    const forms = [
      encodeURIComponent(encodeURIComponent(task.id)),
      encodeURIComponent(decodeURIComponent(task.id)),
    ];

    for (const form of forms) {
      expect(openedBy(`/task/${form}`)).toEqual([task.id]);
    }
  });
});
