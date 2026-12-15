import * as React from "react";
import { QueryClientProvider } from "@tanstack/react-query";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

// The capture lands through the store, on an in-memory task database.
// The create holds, so the test sees the row while it still carries
// its provisional id.

vi.mock("@/lib/notifications", () => ({
  ensureNotificationPermission: async () => true,
  scheduleAt: async () => "alarm",
  cancelAllScheduled: async () => undefined,
  cancelScheduled: async () => undefined,
}));

import { Landing } from "@/components/motion/landing";
import { makeQueryClient } from "@/lib/react-query";
import { useCaptureTask } from "@/stores/tasks/mutations/use-capture-task";
import { rowKey } from "@/stores/tasks/rows";
import { useTaskList } from "@/stores/tasks/task-state";
import { TasksProvider } from "@/stores/tasks/tasks-provider";
import { testTaskDb } from "@/testing/task-db";

function CaptureButton() {
  const run = useCaptureTask();
  return (
    <button onClick={() => void run({ name: "Buy stamps" }, { kind: "main" })}>
      capture
    </button>
  );
}

function Rows() {
  const tasks = useTaskList();
  return (
    <>
      {tasks.map((task) => (
        <Landing key={rowKey(task.id)} id={task.id}>
          <span data-testid="row" data-id={task.id}>
            Buy stamps
          </span>
        </Landing>
      ))}
    </>
  );
}

function Bodies() {
  return (
    <>
      <CaptureButton />
      <Rows />
    </>
  );
}

async function flush(): Promise<void> {
  await act(async () => {
    for (let turn = 0; turn < 4; turn += 1) {
      const { promise, resolve } = Promise.withResolvers<void>();
      setTimeout(resolve, 0);
      await promise;
    }
  });
}

/** The view that carries the entrance: the one around the row. */
function entranceOf(element: HTMLElement) {
  return element.parentElement as HTMLElement;
}

let releaseCreate: (() => void) | null = null;

async function mount(): Promise<VoidFunction> {
  const gate = Promise.withResolvers<void>();
  let holding = false;
  releaseCreate = gate.resolve;
  const { store } = testTaskDb([], {
    hooks: {
      delay: () => (holding ? gate.promise : Promise.resolve()),
      guard: () => undefined,
    },
  });
  const client = makeQueryClient();
  const defaults = client.getDefaultOptions();
  client.setDefaultOptions({
    ...defaults,
    queries: { ...defaults.queries, retry: false, gcTime: Infinity },
  });
  const view = render(
    <QueryClientProvider client={client}>
      <TasksProvider store={store}>
        <Bodies />
      </TasksProvider>
    </QueryClientProvider>,
  );
  await flush();
  holding = true;
  return view.unmount;
}

beforeEach(() => {
  releaseCreate = null;
});

describe("the capture landing", () => {
  it("plays on the provisional id and keeps the row mounted when the create lands", async () => {
    await mount();
    fireEvent.click(screen.getByRole("button", { name: "capture" }));
    await flush();

    const shown = screen.getByTestId("row");
    expect(shown.dataset.id, "the row mounts under its provisional id").toMatch(
      /^pending:\/\//,
    );
    await waitFor(() =>
      expect(entranceOf(shown).style.animationName).not.toBe(""),
    );
    const entrance = entranceOf(shown).style.animationName;

    await act(async () => {
      releaseCreate?.();
      await Promise.resolve();
    });
    await flush();

    const landed = screen.getByTestId("row");
    expect(landed.dataset.id).not.toMatch(/^pending:\/\//);
    expect(landed).toBe(shown);
    expect(entranceOf(landed).style.animationName).toBe(entrance);
  });
});
