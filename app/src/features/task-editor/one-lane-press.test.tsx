// A press can write a task's note while its editor is open. The editor
// saves against the text it opened, so it meets the press and says so
// instead of burying it (ADR 20261210-how-the-app-writes-the-vault).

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
import { makeQueryClient } from "@/lib/react-query";
import { OverlayHost } from "@/components/ui/overlay-host";
import { TasksProvider } from "@/stores/tasks/tasks-provider";
import { performAlertPress } from "@/stores/tasks/alert-actions";
import { createVaultTaskStore } from "@/stores/tasks/vault-store";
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
});

describe("the task editor and a press", () => {
  it("refuses a stale save and keeps the press", async () => {
    await mount();

    fireEvent.click(screen.getByRole("button", { name: "open task" }));
    await flush();

    await act(async () => {
      await performAlertPress(createVaultTaskStore(vault, MEMORY_ROOT), {
        taskId: CALL,
        action: { kind: "done" },
        name: "Call",
        key: "press-done",
        at: Date.now(),
      });
    });
    await flush();

    fireEvent.click(screen.getByRole("button", { name: "add due date" }));
    fireEvent.click(screen.getByRole("button", { name: "Tomorrow" }));

    expect(
      await screen.findByText(
        "The note changed on disk. Retry writes this change onto it.",
        undefined,
      ),
    ).toBeTruthy();
    const text = vault.hooks.read("Tasks/Call.md") ?? "";
    expect(text).toContain("completed:");
    expect(text).not.toContain("due:");
  });
});
