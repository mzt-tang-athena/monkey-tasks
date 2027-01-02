
import * as React from "react";
import { QueryClientProvider } from "@tanstack/react-query";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  MEMORY_ROOT,
  createMemoryVault,
  type MemoryVault,
} from "@/lib/vault/adapters/memory";
import { VaultProvider } from "@/lib/vault/vault-provider";
import type { AlertAction } from "@/lib/alerts/actions";
import { makeQueryClient } from "@/lib/react-query";
import { OverlayHost } from "@/components/ui/overlay-host";
import { TasksProvider } from "@/stores/tasks/tasks-provider";
import { performAlertPress } from "@/stores/tasks/alert-actions";
import { useTaskEditor } from "@/hooks/use-task-editor";
import { sharedFakeAppFiles } from "@/testing/fake-app-files";
import { TaskEditorProvider } from "./task-editor-provider";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const TASKS = `${MEMORY_ROOT}/Tasks`;
const CALL = `${TASKS}/Call.md`;
const CALL_TEXT =
  '---\nkind: "[[tasks]]"\ncreated: 2026-10-20\ntitle: Call\n---\n\nBody.\n';

let vault: MemoryVault;

vi.mock("react-native", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-native")>()),
  Platform: {
    OS: "android",
    select: () => undefined,
  },
  AppState: {
    addEventListener: () => ({ remove: () => undefined }),
  },
}));

vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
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

vi.mock("expo-file-system", async () => {
  const { sharedFakeAppFiles: files } = await import("@/testing/fake-app-files");
  return { File: files.File, Paths: { document: files.document } };
});

vi.mock("@/lib/notifications", () => ({
  ensureNotificationPermission: async () => true,
  ensureChannels: async () => undefined,
  refreshChannels: async () => undefined,
  scheduleRing: async () => "alarm",
  cancelScheduled: async () => undefined,
  listScheduledDetailed: async () => [],
  listDeliveredDetailed: async () => [],
  dismissDelivered: async () => undefined,
  postActionFailure: async () => undefined,
  clearActionFailureNotice: async () => undefined,
}));

vi.mock("@/lib/alerts/acked", () => ({
  loadAcked: () => ({}),
  isAcked: () => false,
  recordAcks: () => undefined,
}));

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function flush(turns = 6): Promise<void> {
  await act(async () => {
    for (let turn = 0; turn < turns; turn += 1) {
      await wait(0);
    }
  });
}

function Open() {
  const editor = useTaskEditor();
  return <button onClick={() => editor.open(CALL)}>open task</button>;
}

async function mount(): Promise<void> {
  const client = makeQueryClient();
  const defaults = client.getDefaultOptions();
  client.setDefaultOptions({
    ...defaults,
    queries: { ...defaults.queries, retry: false },
  });
  await act(async () => {
    render(
      <GestureHandlerRootView style={{ flex: 1 }}>
        <QueryClientProvider client={client}>
        <VaultProvider adapter={vault}>
          <TasksProvider>
            <OverlayHost>
              <TaskEditorProvider>
                <Open />
              </TaskEditorProvider>
            </OverlayHost>
          </TasksProvider>
        </VaultProvider>
        </QueryClientProvider>
      </GestureHandlerRootView>,
    );
  });
  await flush();
}

beforeEach(() => {
  vault = createMemoryVault({ "Tasks/Call.md": CALL_TEXT });
  sharedFakeAppFiles.reset();
});

afterEach(async () => {
  await flush();
  vi.useRealTimers();
});

describe("the task editor and a press", () => {
  const keepMine = async () => {
    expect(screen.getByText("Not saved.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /^keep mine/ }));
    await flush();
    expect(screen.queryByText("Not saved.")).toBeNull();
  };

  it("asks before a date goes onto a task Done closed, and Keep mine keeps the press", async () => {
    await mount();

    fireEvent.click(screen.getByRole("button", { name: "open task" }));
    await flush();

    await act(async () => {
      await performAlertPress(vault, {
        uri: CALL,
        action: { kind: "done" },
        name: "Call",
        key: "press-done",
        at: Date.now(),
      });
    });
    await flush();

    fireEvent.click(screen.getByRole("button", { name: "add due date" }));
    fireEvent.click(screen.getByRole("button", { name: "Tomorrow" }));
    await flush();

    expect(vault.hooks.read("Tasks/Call.md")).not.toContain("due:");
    await keepMine();
    const text = vault.hooks.read("Tasks/Call.md") ?? "";
    expect(text).toContain("completed:");
    expect(text).toContain("due:");
  });

  const dated = (kind: string, due: string) =>
    [
      "---",
      `kind: "[[${kind}]]"`,
      "created: 2026-10-20",
      `due: ${due}`,
      "recurrence: FREQ=WEEKLY",
      "title: Call",
      "---",
      "",
      "Body.",
      "",
    ].join("\n");
  const pressThenPickTomorrow = async (text: string, action: AlertAction) => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 11, 28, 12) });
    vault = createMemoryVault({ "Tasks/Call.md": text });
    await mount();
    fireEvent.click(screen.getByRole("button", { name: "open task" }));
    await flush();
    await act(async () => {
      const at = Date.now();
      await performAlertPress(vault, { uri: CALL, action, name: "Call", key: "press", at });
    });
    await flush();
    fireEvent.click(screen.getByRole("button", { name: "change due date" }));
    fireEvent.click(screen.getByRole("button", { name: "Tomorrow" }));
    await flush();
  };
  const call = () => vault.hooks.read("Tasks/Call.md") ?? "";
  const nextNote = () => {
    const files = vault.hooks.files();
    const path = Object.keys(files).find((each) => each !== "Tasks/Call.md") ?? "";
    return files[path] ?? "";
  };

  it("asks before a date goes onto the repeating task Done closed, and Keep mine leaves the next one alone", async () => {
    await pressThenPickTomorrow(dated("tasks", "2026-12-28"), { kind: "done" });

    expect(call()).toContain("due: 2026-12-28");
    await keepMine();
    expect(call()).toContain("completed:");
    expect(call()).toContain("due: 2026-12-29");
    expect(nextNote()).toContain("due: 2027-01-04");
    expect(nextNote()).not.toContain("completed:");
  });

  it("asks when Done moved the date of a quest, and Keep mine keeps it done", async () => {
    await pressThenPickTomorrow(dated("quests", "2026-12-24"), { kind: "done" });

    expect(call()).toContain("due: 2026-12-28");
    await keepMine();
    expect(call()).toContain("due: 2026-12-29");
    expect(call()).toContain("completed:");
    expect(nextNote()).toContain("due: 2027-01-04");
  });

  it("asks when a reminder button moved the date", async () => {
    const target = "2027-01-02T09:00";
    await pressThenPickTomorrow(dated("tasks", "2026-12-28"), { kind: "reschedule", target });

    expect(screen.getByText("Not saved.")).toBeTruthy();
    expect(call()).toContain(`due: ${target}`);
  });
});
