import "@/testing/reduced-motion";
import * as React from "react";
import { QueryClientProvider } from "@tanstack/react-query";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { act, cleanup, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AlertRing } from "@/lib/alerts/rings";
import { DONE_BUTTON } from "@/lib/alerts/actions";
import { openTask } from "@/lib/task-route";
import { makeQueryClient } from "@/lib/react-query";
import { draftOf } from "@/lib/task-edit";
import {
  MEMORY_ROOT,
  createMemoryVault,
  type MemoryVault,
} from "@/lib/vault/adapters/memory";
import { VaultProvider } from "@/lib/vault/vault-provider";
import { OverlayHost } from "@/components/ui/overlay-host";
import { performAlertPress, pressOf } from "@/stores/tasks/alert-actions";
import { writeCachedRows } from "@/stores/tasks/row-cache";

import { TasksProvider } from "@/stores/tasks/tasks-provider";
import { sharedFakeAppFiles } from "@/testing/fake-app-files";
import { Routed } from "@/testing/routed";
import { useStoreSnapshot, type StoreSnapshot } from "@/testing/store-snapshot";
import type { TaskItem } from "@/types/task";
import { TaskEditorProvider } from "./task-editor-provider";
import TaskEditorScreen from "./task-editor-screen";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const phone = vi.hoisted(() => ({
  rings: new Map<string, AlertRing>(),
  failures: [] as unknown[],
  show: (_path: string | null) => {},
}));

vi.mock("expo-router", async () => ({
  ...(await import("@/testing/routed")).routerHooks,
  router: {
    push: (path: string) => phone.show(path),
    canGoBack: () => true,
    back: () => phone.show(null),
    replace: () => phone.show(null),
  },
  Stack: { Screen: () => null },
}));

vi.mock("react-native", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-native")>()),
  Platform: { OS: "android", select: () => undefined },
  AppState: { addEventListener: () => ({ remove: () => undefined }) },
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
  return { File: files.File, Directory: files.Directory, Paths: { document: files.document } };
});

vi.mock("@/lib/notifications", () => ({
  ensureNotificationPermission: async () => true,
  ensureChannels: async () => undefined,
  refreshChannels: async () => undefined,
  scheduleRing: async (ring: AlertRing) => void phone.rings.set(ring.id, ring),
  cancelScheduled: async (id: string) => void phone.rings.delete(id),
  listScheduledDetailed: async () =>
    [...phone.rings.values()].map((ring) => ({ id: ring.id, data: ring })),
  listDeliveredDetailed: async () => [],
  dismissDelivered: async () => undefined,
  postActionFailure: async (failure: unknown) => void phone.failures.push(failure),
  clearActionFailureNotice: async () => undefined,
}));

const DUE = "2099-01-02T09:00";
const LATER = "2099-01-03T09:00";
const note = (body: string) =>
  `---\nkind: "[[tasks]]"\ncreated: 2026-10-20\ndue: ${DUE}\n---\n\n${body}\n`;

let vault: MemoryVault;
let store: StoreSnapshot;

function App() {
  const snapshot = useStoreSnapshot();
  const [path, show] = React.useState<string | null>(null);
  React.useEffect(() => {
    store = snapshot;
    phone.show = show;
  }, [snapshot]);
  return path == null ? null : (
    <Routed path={path}>
      <TaskEditorScreen />
    </Routed>
  );
}

async function flush(): Promise<void> {
  await act(async () => {
    for (let turn = 0; turn < 8; turn += 1) {
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  });
}

async function start(): Promise<void> {
  cleanup();
  await act(async () => {
    render(
      <GestureHandlerRootView style={{ flex: 1 }}>
        <QueryClientProvider client={makeQueryClient()}>
          <VaultProvider adapter={vault}>
            <TasksProvider>
              <OverlayHost>
                <TaskEditorProvider>
                  <App />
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

async function restart(): Promise<void> {
  writeCachedRows({
    root: MEMORY_ROOT,
    tasksDir: store.tasksDir,
    tab: "Today",
    tasks: store.tasks,
    lists: [],
    brokenLists: [],
  });
  await start();
}

function named(name: string): TaskItem {
  const task = store.tasks.find((each) => each.name === name);
  if (task == null) {
    throw new Error(`no row for ${name}`);
  }
  return task;
}

async function add(name: string, due = DUE): Promise<void> {
  await act(() => store.capture({ name, due }, { kind: "main" }));
  await flush();
}

async function rename(from: string, to: string): Promise<void> {
  const task = named(from);
  await act(async () => void (await store.edit(task, { ...draftOf(task), name: to })));
  await flush();
}

async function tapReminder(name: string): Promise<string | null> {
  const rings = [...phone.rings.values()].filter((ring) => ring.title === name);
  expect(rings).toHaveLength(1);
  act(() => openTask(rings[0].uri));
  await flush();
  return (
    screen.queryByRole<HTMLInputElement>("textbox", { name: "Task name" })?.value ??
    screen.queryByText(/no longer here/)?.textContent ??
    null
  );
}

beforeEach(async () => {
  phone.rings.clear();
  phone.failures = [];
  sharedFakeAppFiles.reset();
  vault = createMemoryVault({ "Tasks/Kept.md": note("Kept body.") });
  await start();
});

describe("a tap on a reminder", () => {
  it("opens a task that was in the vault at the start", async () => {
    expect(await tapReminder("Kept")).toBe("Kept");
  });

  it("opens a task made in the app", async () => {
    await add("Made");

    expect(await tapReminder("Made")).toBe("Made");
  });

  it("opens a task made in the app after a restart", async () => {
    await add("Made");
    await restart();

    expect(await tapReminder("Made")).toBe("Made");
  });

  it("opens a task renamed since the reminder was set", async () => {
    await rename("Kept", "Kept longer");

    expect(await tapReminder("Kept longer")).toBe("Kept longer");
  });

  it("opens a renamed task after a restart", async () => {
    await rename("Kept", "Kept longer");
    await restart();

    expect(await tapReminder("Kept longer")).toBe("Kept longer");
  });

  it("opens the note that took a renamed task's old name", async () => {
    await rename("Kept", "Kept longer");
    await add("Kept", LATER);

    expect(await tapReminder("Kept")).toBe("Kept");
  });
});

describe("Done on a reminder", () => {
  async function pressDone(name: string): Promise<string[]> {
    const ring = [...phone.rings.values()].find((each) => each.title === name)!;
    const press = pressOf({ uri: ring.uri, base: ring.base, button: DONE_BUTTON, name, key: name });
    await act(async () => void (await performAlertPress(vault, press!)));
    await flush();
    return Object.entries(vault.hooks.files())
      .filter(([, text]) => text.includes("completed:"))
      .map(([path]) => path);
  }

  it("closes a task made in the app, before and after a restart", async () => {
    await add("Made");
    await restart();
    await add("Made next");

    expect(await pressDone("Made")).toEqual(["Tasks/Made.md"]);
  });

  it("closes a renamed task, not the note that took its old name", async () => {
    await rename("Kept", "Kept longer");
    await add("Kept", LATER);

    expect(await pressDone("Kept longer")).toEqual(["Tasks/Kept longer.md"]);
  });

  it("says so and changes no file when its task has moved since", async () => {
    await add("Made");
    const ring = [...phone.rings.values()].find((each) => each.title === "Made")!;
    await rename("Made", "Made later");
    const before = vault.hooks.files();
    const press = pressOf({ ...ring, button: DONE_BUTTON, name: "Made", key: "Made" });
    await act(async () => void (await performAlertPress(vault, press!)));
    await flush();

    expect(vault.hooks.files()).toEqual(before);
    expect(phone.failures).toHaveLength(1);
  });

  it("closes the note that took the old name, not the renamed task", async () => {
    await rename("Kept", "Kept longer");
    await add("Kept", LATER);

    expect(await pressDone("Kept")).toEqual(["Tasks/Kept.md"]);
  });
});

describe("a sheet a reminder opened", () => {
  const field = (name: string) => screen.queryByRole<HTMLInputElement>("textbox", { name });

  beforeEach(async () => {
    await add("Made");
    await tapReminder("Made");
  });

  it("stays on its task when the app renames the file", async () => {
    await rename("Made", "Made later");
    await act(() => store.refresh());
    await flush();

    expect(named("Made later").uri).toBe(`${MEMORY_ROOT}/Tasks/Made later.md`);
    expect(field("Task name")).not.toBeNull();
    expect(screen.queryByText(/no longer here/)).toBeNull();
    await act(() => store.toggle(named("Made later")));
    await flush();
    expect(vault.hooks.read("Tasks/Made later.md")).toContain("completed:");
    expect(vault.hooks.read("Tasks/Kept.md")).toBe(note("Kept body."));
  });

  it("does not move to a note that takes its task's old name", async () => {
    await rename("Made", "Made later");
    vault.hooks.write("Tasks/Made.md", note("Another note."));
    await act(() => store.refresh());
    await flush();

    expect(field("Task name")).not.toBeNull();
    expect(screen.queryByText("Another note.")).toBeNull();
  });

});

describe("a sheet whose file another app renames", () => {
  it("closes, and shows no other task", async () => {
    await tapReminder("Kept");
    await vault.remove(named("Kept").uri);
    vault.hooks.write("Tasks/Kept elsewhere.md", note("Kept body."));
    await act(() => store.refresh());
    await flush();

    expect(store.tasks.map((task) => task.name)).toEqual(["Kept elsewhere"]);
    expect(screen.queryByRole("textbox", { name: "Task name" })).toBeNull();
    expect(screen.queryByText(/no longer here/)).toBeNull();
  });
});

describe("a reminder whose file another app renamed", () => {
  it("opens no other task", async () => {
    const { uri } = named("Kept");
    await vault.remove(uri);
    vault.hooks.write("Tasks/Kept elsewhere.md", note("Kept body."));
    await start();
    act(() => openTask(uri));
    await flush();

    expect(screen.queryByRole("textbox", { name: "Task name" })).toBeNull();
    expect(screen.queryByText("That note is no longer here.")).not.toBeNull();
  });
});

describe("Pick a day on a reminder's snooze sheet", () => {
  it("opens the date picker of a task made in the app", async () => {
    await add("Made");
    const [ring] = [...phone.rings.values()].filter((each) => each.title === "Made");
    act(() => openTask(ring.uri, { picker: "due" }));
    await flush();

    expect(screen.queryByText(/no longer here/)).toBeNull();
    expect(screen.queryByRole("button", { name: "Tomorrow" })).not.toBeNull();
  });
});
