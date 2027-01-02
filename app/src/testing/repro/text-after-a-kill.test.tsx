import "@/testing/reduced-motion";
import * as React from "react";
import { QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";

import { GestureHandlerRootView } from "react-native-gesture-handler";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { BottomBar } from "@/components/bottom-bar/bottom-bar";
import { OverlayHost } from "@/components/ui/overlay-host";
import { UnsavedProvider } from "@/components/unsaved/unsaved-provider";
import { CaptureDock } from "@/features/capture/components/capture-dock";
import { SendsProvider } from "@/features/capture/sends-provider";
import { NoteDock } from "@/features/inbox-notes/components/note-dock";
import NoteEditorScreen from "@/features/inbox-notes/note-editor-screen";
import { NoteEditsProvider } from "@/features/inbox-notes/note-edits-provider";
import { TaskEditorProvider } from "@/features/task-editor/task-editor-provider";
import TaskEditorScreen from "@/features/task-editor/task-editor-screen";
import { useTaskEditor } from "@/hooks/use-task-editor";
import { useStart } from "@/lib/drafts/use-start";
import { noteRoute } from "@/lib/inbox-notes/model";
import { makeQueryClient } from "@/lib/react-query";
import { openTask } from "@/lib/task-route";
import { MEMORY_ROOT, createMemoryVault, type MemoryVault } from "@/lib/vault/adapters/memory";
import { resetLane } from "@/lib/vault/lane";
import { VaultProvider } from "@/lib/vault/vault-provider";
import type { CachedRows } from "@/stores/tasks/row-cache";
import { TasksProvider } from "@/stores/tasks/tasks-provider";
import { DRAFTS_BEFORE_FAILURES } from "@/testing/drafts-before-failures";
import { sharedFakeAppFiles } from "@/testing/fake-app-files";
import { FakeScreens, fakeRouter } from "@/testing/fake-router";

const phone = vi.hoisted(() => ({ Focus: null as unknown, alert: null as { uri: string } | null }));
const lastSession = vi.hoisted(() => ({ rows: null as CachedRows | null }));

vi.mock("react-native", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-native")>()),
  BackHandler: (await import("@/testing/fake-router")).fakeBackHandler,
}));
vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
}));
vi.mock("react-native-keyboard-controller", async () => {
  const { useSharedValue } = await import("react-native-reanimated");
  return {
    KeyboardAwareScrollView: (await import("react-native")).View,
    useReanimatedKeyboardAnimation: () => ({
      height: useSharedValue(0),
      progress: useSharedValue(0),
    }),
    useKeyboardState: () => 0,
  };
});
vi.mock("expo-router", async () => {
  const { createContext, use } = await import("react");
  const { fakeExpoRouter } = await import("@/testing/fake-router");
  const Focus = createContext(true);
  phone.Focus = Focus;
  return {
    ...fakeExpoRouter,
    useIsFocused: () => {
      const onTop = fakeExpoRouter.useIsFocused();
      return use(Focus) && onTop;
    },
  };
});
vi.mock("expo-file-system", async () => {
  const { sharedFakeAppFiles: files } = await import("@/testing/fake-app-files");
  return { File: files.File, Directory: files.Directory, Paths: { document: files.document } };
});
vi.mock("@/stores/tasks/row-cache", () => ({
  readCachedRows: () => lastSession.rows,
  writeCachedRows: () => undefined,
}));
vi.mock("@/lib/notifications", () => ({
  takeAlertResponse: () => {
    const taken = phone.alert;
    phone.alert = null;
    return taken;
  },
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

const noteOf = (title: string) =>
  `---\nkind: "[[tasks]]"\ncreated: 2026-10-20T09:00\ntitle: ${title}\n---\n\nBody.\n`;
const IDEA = `${MEMORY_ROOT}/Inbox/Idea.md`;
const BINS = `${MEMORY_ROOT}/Tasks/Bins.md`;
const TARGETS = [{ kind: "main" as const }];
const PLANNER_DAY = "/planner?day=2026-12-30";

let vault: MemoryVault;

const flush = (turns = 12) =>
  act(async () => {
    for (let turn = 0; turn < turns; turn += 1) {
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  });
const wait = (ms: number) =>
  act(async () => void (await new Promise((done) => setTimeout(done, ms))));
const tap = async (name: string) => {
  fireEvent.click(screen.getByRole("button", { name }));
  await flush();
};
const go = async (path: string) => {
  act(() => fakeRouter.navigate(path));
  await flush();
};
const type = async (field: HTMLElement, value: string) => {
  fireEvent.change(field, { target: { value } });
  await flush();
};
const valueOf = (field: HTMLElement) => (field as HTMLTextAreaElement).value;
const sheet = () => screen.queryByRole("dialog");
const sheetsGone = () => waitFor(() => expect(sheet()).toBeNull());
const message = () => screen.queryByRole("alert");
const said = () => message()?.textContent ?? "";
const answer = async (label: string) => {
  const button = within(screen.getByRole("alert")).getByText(label).closest("button")!;
  await waitFor(() => expect(button.disabled).toBe(false));
  fireEvent.click(button);
  await flush();
};

function Tab({ on, children }: { on: boolean; children: React.ReactNode }) {
  const Focus = phone.Focus as React.Context<boolean>;
  const [visited, visit] = React.useState(on);
  if (on && !visited) {
    visit(true);
  }
  return (
    <div aria-hidden={!on}>
      <Focus.Provider value={on}>{visited ? children : null}</Focus.Provider>
    </div>
  );
}

function Row() {
  const editor = useTaskEditor();
  return <button onClick={() => editor.open(`${MEMORY_ROOT}/Tasks/Call.md`)}>row Call</button>;
}

const draw = (path: string) =>
  path.startsWith("/note/") ? (
    <NoteEditorScreen />
  ) : path.startsWith("/task/") ? (
    <TaskEditorScreen />
  ) : path === "/settings" ? null : (
    <>
      <Tab on={path === "/"}>
        <Row />
        <BottomBar
          action={<CaptureDock kind="capture-lists" targets={TARGETS} defaultTargetIndex={0} />}
        />
      </Tab>
      <Tab on={path.startsWith("/planner")}>
        <BottomBar
          action={
            <CaptureDock
              kind="capture-planner"
              targets={TARGETS}
              defaultTargetIndex={0}
              dueDay={path.split("day=")[1] ?? "2026-10-26"}
            />
          }
        />
      </Tab>
      <Tab on={path === "/inbox"}>
        <BottomBar action={<NoteDock />} />
      </Tab>
    </>
  );

function App() {
  const alert = useStart();
  React.useEffect(() => {
    if (alert != null) {
      openTask(alert.uri);
    }
  }, [alert]);
  const [client] = React.useState(makeQueryClient);
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <QueryClientProvider client={client}>
        <VaultProvider adapter={vault}>
          <TasksProvider>
            <OverlayHost>
              <UnsavedProvider>
                <TaskEditorProvider>
                  <NoteEditsProvider>
                    <SendsProvider>
                      <FakeScreens draw={draw} />
                    </SendsProvider>
                  </NoteEditsProvider>
                </TaskEditorProvider>
              </UnsavedProvider>
            </OverlayHost>
          </TasksProvider>
        </VaultProvider>
      </QueryClientProvider>
    </GestureHandlerRootView>
  );
}

async function killAndStart(at = "/") {
  cleanup();
  fakeRouter.reset(at);
  render(<App />);
  await flush();
}

const taskName = () => screen.getByRole("textbox", { name: "Task name" });

async function killAndTapReminder() {
  phone.alert = { uri: BINS };
  await killAndStart();
  expect(valueOf(taskName())).toBe("Bins");
  await tap("close the task");
  await sheetsGone();
}

const starts: [string, () => Promise<void>][] = [
  ["a plain start", killAndStart],
  ["a start from a reminder", killAndTapReminder],
];

type Typed = {
  page: string;
  open: string[];
  close?: string;
  field: () => HTMLElement;
  text: string;
  tells: string;
};

const addTask = () => screen.getByPlaceholderText("Add a task");
const kinds: Record<string, Typed> = {
  "a new task": {
    page: "/",
    open: ["add task"],
    close: "close capture",
    field: addTask,
    text: "Buy milk",
    tells: "Buy milkis not added yet.",
  },
  "a new task on a Planner day": {
    page: PLANNER_DAY,
    open: ["add task"],
    close: "close capture",
    field: addTask,
    text: "Book a table",
    tells: "Book a tableis not added yet.",
  },
  "a new Inbox note": {
    page: "/inbox",
    open: ["add note"],
    close: "close note capture",
    field: () => screen.getByPlaceholderText("Write a note"),
    text: "Pack socks",
    tells: "Pack socksis not added yet.",
  },
  "a task's name": {
    page: "/",
    open: ["row Call"],
    field: taskName,
    text: "Call Dad",
    tells: "Callhas text that is not saved.Call Dad",
  },
  "a task's note": {
    page: "/",
    open: ["row Call", "edit note"],
    field: () => screen.getByRole("textbox", { name: "Note" }),
    text: "Ask about Sunday",
    tells: "Callhas text that is not saved.Ask about Sunday",
  },
  "an Inbox note": {
    page: noteRoute(IDEA),
    open: [],
    field: () => screen.getByLabelText("note body"),
    text: "A better idea",
    tells: "“Idea”has text that is not saved.",
  },
};
const names = Object.keys(kinds);
const underAdd = names.filter((name) => kinds[name].close != null);

const typeInto = async ({ page, open, field, text }: Typed) => {
  await go(page);
  for (const button of open) {
    await tap(button);
  }
  await type(field(), text);
};
const shows = ({ page, field, text }: Typed) => {
  expect(valueOf(field())).toBe(text);
  if (field !== kinds["a task's name"].field && field !== kinds["a task's note"].field) {
    expect(fakeRouter.path()).toBe(page);
  }
};

const answerEach = async (expected: Typed[]) => {
  const left = [...expected];
  while (left.length > 0) {
    await answer("Open");
    const shown = screen.queryAllByRole("textbox").map(valueOf);
    const found = left.filter(({ text }) => shown.includes(text));
    expect(found).not.toEqual([]);
    found.forEach((each) => left.splice(left.indexOf(each), 1));
    for (const close of ["done with the note", "close the task", "close capture", "close note capture"]) {
      if (screen.queryByRole("button", { name: close }) != null) {
        await tap(close);
      }
    }
    await sheetsGone();
    if (fakeRouter.path() === noteRoute(IDEA)) {
      await wait(1100);
      await go("/");
    }
  }
  expect(message()).toBeNull();
};

beforeEach(async () => {
  cleanup();
  resetLane();
  sharedFakeAppFiles.reset();
  phone.alert = null;
  lastSession.rows = null;
  vault = createMemoryVault({
    "Tasks/Call.md": noteOf("Call"),
    "Tasks/Bins.md": noteOf("Bins"),
    "Inbox/Idea.md": "An idea",
  });
  await killAndStart();
});

describe.each(names)("the text of %s, typed and not saved", (name) => {
  const kind = kinds[name];
  const isToldAndOpens = async () => {
    expect(sheet()).toBeNull();
    expect(said()).toContain(kind.tells);
    expect(said()).not.toContain("more not saved.");
    await answer("Open");
    shows(kind);
    expect(message()).toBeNull();
  };

  beforeEach(() => typeInto(kind));

  it("is told after a start from a reminder, which opens its own task", async () => {
    await killAndTapReminder();

    await isToldAndOpens();
  });

  it("is still told when the app dies before the user answers", async () => {
    await killAndTapReminder();
    await killAndStart();

    await isToldAndOpens();
  });

  it("is told when a start dies before the returned text has settled", async () => {
    await killAndStart();
    shows(kind);
    await killAndStart();

    expect(fakeRouter.path()).toBe("/");
    await isToldAndOpens();
  });

  it("is told after a start from a link to another page", async () => {
    await killAndStart("/settings");

    await isToldAndOpens();
  });

  it("stays where it was typed once the user dismisses its message, and no start tells it", async () => {
    await killAndTapReminder();
    await answer("Dismiss");
    expect(message()).toBeNull();
    for (const [, start] of starts) {
      await start();
      expect(sheet()).toBeNull();
      expect(message()).toBeNull();
    }

    await go(kind.page);
    for (const button of kind.open) {
      await tap(button);
    }
    expect(valueOf(kind.field())).toBe(kind.text);
  });

  it("comes back open without a word after a plain start, each time", async () => {
    for (const time of ["first", "second"]) {
      await killAndStart();
      shows(kind);
      await wait(1100);
      expect(message(), time).toBeNull();
    }
  });
});

describe.each(underAdd)("a sheet of %s that the user closed", (name) => {
  const kind = kinds[name];

  it.each(starts)("stays closed after %s, says nothing, and keeps its text", async (_way, start) => {
    await typeInto(kind);
    await tap(kind.close!);
    await sheetsGone();
    await start();

    expect(sheet()).toBeNull();
    expect(message()).toBeNull();
    await go(kind.page);
    await tap(kind.open[0]);
    shows(kind);
  });
});

it.each(underAdd)("Add shows the hidden text of %s, and ends its message", async (name) => {
  const kind = kinds[name];
  await typeInto(kind);
  await killAndTapReminder();
  await go(kind.page);
  await tap(kind.open[0]);
  shows(kind);
  await tap(kind.close!);
  await sheetsGone();

  expect(message()).toBeNull();
});

const drafts = () =>
  Object.entries(localStorage).filter(([file]) => file.startsWith("monkey-tasks-draft-"));
const putBack = (files: [string, string][]) => {
  drafts().forEach(([file]) => localStorage.removeItem(file));
  files.forEach(([file, text]) => localStorage.setItem(file, text));
};
const notesWith = (text: string) =>
  Object.entries(vault.hooks.files()).filter((file) => file.some((part) => part.includes(text)));
const sendIt = () =>
  tap(screen.queryByRole("button", { name: "send task" }) ? "send task" : "save note");
const killDuring = async (send: () => Promise<void>, { landed }: { landed: boolean }) => {
  const { create } = vault;
  let atTheKill: [string, string][] = [];
  vault.create = async (...note) => {
    if (!landed) {
      atTheKill = drafts();
      throw new Error("killed");
    }
    const made = await create(...note);
    atTheKill = drafts();
    return made;
  };
  await send();
  cleanup();
  vault.create = create;
  putBack(atTheKill);
  expect(atTheKill).toHaveLength(1);
};
const doAsTheAppSays = async () => {
  if (message() != null) {
    await answer("Open");
  }
  if (sheet() != null) {
    await sendIt();
    await sheetsGone();
  }
};

const EARLIER = new Date(2026, 9, 26, 9, 0, 7).getTime();

describe.each(underAdd)("a kill while the vault takes %s", (name) => {
  const kind = kinds[name];

  it.each(starts)("adds it once when it had landed, after %s", async (_way, start) => {
    await typeInto(kind);
    await killDuring(sendIt, { landed: true });
    await start();
    await doAsTheAppSays();

    expect(notesWith(kind.text)).toHaveLength(1);
    expect(drafts()).toEqual([]);
  });

  it.each(starts)("tells of it when it had not landed, after %s", async (_way, start) => {
    await typeInto(kind);
    await killDuring(sendIt, { landed: false });
    expect(notesWith(kind.text)).toEqual([]);
    await start();

    expect(sheet()).toBeNull();
    expect(said()).toContain(kind.tells);
    await doAsTheAppSays();
    expect(notesWith(kind.text)).toHaveLength(1);
    expect(drafts()).toEqual([]);
  });

  it("adds it once when a Retry had landed", async () => {
    const clock = vi.spyOn(Date, "now").mockReturnValue(EARLIER);
    await typeInto(kind);
    const { create } = vault;
    vault.create = async () => {
      throw new Error("disk full");
    };
    await sendIt();
    await sheetsGone();
    clock.mockRestore();
    vault.create = create;
    await killDuring(() => answer("Retry"), { landed: true });
    await killAndStart();
    await doAsTheAppSays();

    expect(notesWith(kind.text)).toHaveLength(1);
    expect(drafts()).toEqual([]);
  });

  it("tells of it beside an older note with the same text", async () => {
    const clock = vi.spyOn(Date, "now").mockReturnValue(EARLIER);
    await typeInto(kind);
    await sendIt();
    await sheetsGone();
    clock.mockRestore();
    expect(notesWith(kind.text)).toHaveLength(1);
    await typeInto(kind);
    await killDuring(sendIt, { landed: false });
    await killAndStart();

    expect(said()).toContain(kind.tells);
  });

  it("leaves Add empty beside its message", async () => {
    await typeInto(kind);
    await killDuring(sendIt, { landed: false });
    await killAndStart();
    await go(kind.page);
    await tap(kind.open[0]);
    expect(valueOf(kind.field())).toBe("");
    await tap(kind.close!);
    await sheetsGone();

    expect(said()).toContain(kind.tells);
  });

  it("says that it may not be added when the vault cannot be read", async () => {
    await typeInto(kind);
    await killDuring(sendIt, { landed: true });
    const { list } = vault;
    vault.list = async () => {
      throw new Error("no answer");
    };
    await killAndStart(kind.page === "/inbox" ? "/inbox" : "/");
    await waitFor(() => expect(said()).toContain(`${kind.text}may not be added yet.`), {
      timeout: 10_000,
    });
    vault.list = list;
  }, 15_000);

  it("says nothing of it until the vault is read", async () => {
    await typeInto(kind);
    await killDuring(sendIt, { landed: false });
    const { list } = vault;
    const { promise, resolve } = Promise.withResolvers<void>();
    vault.list = async (folder) => {
      await promise;
      return list(folder);
    };
    await killAndStart();
    expect(message()).toBeNull();

    resolve();
    await waitFor(() => expect(said()).toContain(kind.tells));
  });
});

it.each([
  "Pay bill: water / gas?",
  'Read "Dune" tomorrow 3pm',
  "Café #home 🎉",
  "Call Bins every friday",
])("a kill once the task %s landed leaves one task and no message", async (text) => {
  const before = notesWith("").length;
  await typeInto({ ...kinds["a new task"], text });
  await killDuring(sendIt, { landed: true });
  await killAndStart();

  expect(sheet()).toBeNull();
  expect(message()).toBeNull();
  expect(drafts()).toEqual([]);
  expect(notesWith("")).toHaveLength(before + 1);
});

it("another note from the same minute does not stand in for one that never landed", async () => {
  const clock = vi.spyOn(Date, "now").mockReturnValue(EARLIER);
  const kind = kinds["a new Inbox note"];
  await typeInto({ ...kind, text: "Pack shoes" });
  await sendIt();
  await sheetsGone();
  await typeInto(kind);
  await killDuring(sendIt, { landed: false });
  clock.mockRestore();
  await killAndStart();

  expect(said()).toContain(kind.tells);
});

it("a note that landed beside one of the same name and minute gets no message", async () => {
  const clock = vi.spyOn(Date, "now").mockReturnValue(EARLIER);
  const kind = kinds["a new Inbox note"];
  await typeInto({ ...kind, text: "Pack shoes" });
  await sendIt();
  await sheetsGone();
  await typeInto(kind);
  await killDuring(sendIt, { landed: true });
  clock.mockRestore();
  await killAndStart();

  expect(message()).toBeNull();
  expect(drafts()).toEqual([]);
  expect(notesWith(kind.text)).toHaveLength(1);
});

it("a task that landed gets no message from the rows of the last session", async () => {
  const kind = kinds["a new task"];
  await typeInto(kind);
  await killDuring(sendIt, { landed: true });
  lastSession.rows = {
    version: 1,
    root: MEMORY_ROOT,
    tasksDir: `${MEMORY_ROOT}/Tasks`,
    tab: "Main",
    tasks: [],
    lists: [],
    brokenLists: [],
  };
  const { list } = vault;
  const { promise, resolve } = Promise.withResolvers<void>();
  vault.list = async (folder) => {
    await promise;
    return list(folder);
  };
  await killAndStart();
  expect(message()).toBeNull();

  resolve();
  await waitFor(() => expect(drafts()).toEqual([]));
  expect(message()).toBeNull();
});

it("a task of another name from the same second does not stand in for one that never landed", async () => {
  const clock = vi.spyOn(Date, "now").mockReturnValue(EARLIER);
  const kind = kinds["a new task"];
  await typeInto({ ...kind, text: "Buy bread" });
  await sendIt();
  await sheetsGone();
  await typeInto(kind);
  await killDuring(sendIt, { landed: false });
  clock.mockRestore();
  await killAndStart();

  expect(said()).toContain(kind.tells);
});

describe("several texts that wait", () => {
  it("show in one message that counts the rest, and Open reaches each", async () => {
    for (const name of names) {
      await typeInto(kinds[name]);
      await killAndStart("/settings");
    }
    await killAndTapReminder();

    expect(screen.getAllByRole("alert")).toHaveLength(1);
    expect(said()).toContain("4 more not saved.");
    await answerEach(Object.values(kinds));
  }, 15_000);
});

describe("drafts that an older version marked closed", () => {
  it.each(starts)("are each told after %s", async (_way, start) => {
    for (const [file, text] of Object.entries(DRAFTS_BEFORE_FAILURES)) {
      localStorage.setItem(file, text);
    }
    await start();

    expect(screen.getAllByRole("alert")).toHaveLength(1);
    expect(said()).toContain("3 more not saved.");
    await answerEach(names.filter((name) => name !== "an Inbox note").map((name) => kinds[name]));
  });
});
