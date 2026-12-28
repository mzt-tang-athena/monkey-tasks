import "@/testing/reduced-motion";
import * as React from "react";
import { QueryClientProvider, type QueryClient } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { BottomBar } from "@/components/bottom-bar/bottom-bar";
import { OverlayHost } from "@/components/ui/overlay-host";
import { UnsavedProvider } from "@/components/unsaved/unsaved-provider";
import { CaptureDock } from "@/features/capture/components/capture-dock";
import { NoteDock } from "@/features/inbox-notes/components/note-dock";
import NoteEditorScreen from "@/features/inbox-notes/note-editor-screen";
import { NoteEditsProvider } from "@/features/inbox-notes/note-edits-provider";
import JournalScreen from "@/features/journal/journal-screen";
import { TaskEditorProvider } from "@/features/task-editor/task-editor-provider";
import { useTaskEditor } from "@/hooks/use-task-editor";
import { keptDrafts } from "@/lib/drafts/draft-file";
import { putDraftsAway } from "@/lib/drafts/returning";
import { noteRoute } from "@/lib/inbox-notes/model";
import { makeQueryClient } from "@/lib/react-query";
import { MEMORY_ROOT, createMemoryVault, type MemoryVault } from "@/lib/vault/adapters/memory";
import { resetLane } from "@/lib/vault/lane";
import { VaultProvider } from "@/lib/vault/vault-provider";
import { TasksProvider } from "@/stores/tasks/tasks-provider";
import { DRAFTS_BEFORE_FAILURES } from "@/testing/drafts-before-failures";
import { sharedFakeAppFiles } from "@/testing/fake-app-files";
import { FakeScreens, fakeRouter } from "@/testing/fake-router";
import { pressWhenReady } from "@/testing/press";

const tabs = vi.hoisted(() => ({ Focus: null as unknown }));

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
  tabs.Focus = Focus;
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
vi.mock("@/components/motion/scroll-view", () => ({
  MotionScrollView: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
vi.mock("@/components/motion/tap-area", () => ({
  TapArea: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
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

const noteOf = (title: string) =>
  `---\nkind: "[[tasks]]"\ncreated: 2026-10-20T09:00\ntitle: ${title}\n---\n\nBody.\n`;
const IDEA = `${MEMORY_ROOT}/Inbox/Idea.md`;
const TARGETS = [{ kind: "main" as const }];

let vault: MemoryVault;
let queries: QueryClient;

const flush = (turns = 12) =>
  act(async () => {
    for (let turn = 0; turn < turns; turn += 1) {
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  });
const button = (name: string) => screen.getByRole("button", { name });
const tap = async (name: string) => {
  fireEvent.click(button(name));
  await flush();
};
const press = async (name: string) => {
  await pressWhenReady(name);
  await flush();
};
const said = () =>
  screen
    .queryAllByRole("alert")
    .map((each) => each.textContent)
    .join(" | ");
const type = (field: HTMLElement, value: string) => fireEvent.change(field, { target: { value } });
const valueOf = (field: HTMLElement) => (field as HTMLTextAreaElement).value;
const go = async (path: string) => {
  act(() => fakeRouter.navigate(path));
  await flush();
};
const sheetsGone = () => waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

function Rows() {
  const editor = useTaskEditor();
  return ["Call", "Bins"].map((name) => (
    <button key={name} onClick={() => editor.open(`${MEMORY_ROOT}/Tasks/${name}.md`)}>
      {`row ${name}`}
    </button>
  ));
}

function Tab({ on, children }: { on: boolean; children: React.ReactNode }) {
  const Focus = tabs.Focus as React.Context<boolean>;
  return <Focus.Provider value={on}>{children}</Focus.Provider>;
}

const draw = (path: string) =>
  path.startsWith("/note/") ? (
    <NoteEditorScreen />
  ) : (
    <>
      <Tab on={path === "/"}>
        <Rows />
        <BottomBar
          action={<CaptureDock kind="capture-lists" targets={TARGETS} defaultTargetIndex={0} />}
        />
      </Tab>
      <Tab on={path === "/inbox"}>
        <BottomBar action={<NoteDock />} />
      </Tab>
      <Tab on={path === "/journal"}>
        <JournalScreen />
      </Tab>
    </>
  );

async function start(): Promise<void> {
  cleanup();
  fakeRouter.reset("/");
  queries = makeQueryClient();
  await act(async () => {
    render(
      <GestureHandlerRootView style={{ flex: 1 }}>
        <QueryClientProvider client={queries}>
          <VaultProvider adapter={vault}>
            <TasksProvider>
              <OverlayHost>
                <UnsavedProvider>
                  <TaskEditorProvider>
                    <NoteEditsProvider>
                      <FakeScreens draw={draw} />
                    </NoteEditsProvider>
                  </TaskEditorProvider>
                </UnsavedProvider>
              </OverlayHost>
            </TasksProvider>
          </VaultProvider>
        </QueryClientProvider>
      </GestureHandlerRootView>,
    );
  });
  await flush();
}

const rename = async (task: string, name: string) => {
  await go("/");
  await tap(`row ${task}`);
  type(screen.getByRole("textbox", { name: "Task name" }), name);
  await tap("close the task");
  await sheetsGone();
};
const capture = async (text: string) => {
  await go("/");
  await tap("add task");
  type(screen.getByPlaceholderText("Add a task"), text);
  await tap("send task");
  await sheetsGone();
};
const addNote = async (body: string) => {
  await go("/inbox");
  await tap("add note");
  type(screen.getByPlaceholderText("Write a note"), body);
  await tap("save note");
  await sheetsGone();
};

const owners = {
  "a task": {
    fail: () => rename("Call", "Call Dad"),
    tells: "Call Dad",
    end: "discard the unsaved change",
    comesBack: async () => {
      await go("/");
      await tap("row Call");
      expect(valueOf(screen.getByRole("textbox", { name: "Task name" }))).toBe("Call");
      await tap("close the task");
    },
  },
  "a capture": {
    fail: () => capture("Buy milk"),
    tells: "Buy milk",
    end: "dismiss capture failure",
    comesBack: async () => {
      await go("/");
      await tap("add task");
      expect(valueOf(screen.getByPlaceholderText("Add a task"))).toBe("Buy milk");
      await tap("close capture");
    },
  },
  "a new note": {
    fail: () => addNote("Pack socks"),
    tells: "Pack socks",
    end: "dismiss note failure",
    comesBack: async () => {
      await go("/inbox");
      await tap("add note");
      expect(valueOf(screen.getByPlaceholderText("Write a note"))).toBe("Pack socks");
      await tap("close note capture");
    },
  },
  "an Inbox note edit": {
    fail: async () => {
      await go(noteRoute(IDEA));
      type(screen.getByLabelText("note body"), "A better idea");
      await tap("save note");
      await go("/inbox");
    },
    tells: "“Idea”did not save",
    end: "dismiss the unsaved note",
    comesBack: async () => {
      await go(noteRoute(IDEA));
      expect(valueOf(screen.getByLabelText("note body"))).toBe("A better idea");
      await go("/inbox");
    },
  },
  "a Journal line": {
    fail: async () => {
      await go("/journal");
      fireEvent.click(screen.getByLabelText("Tap to write"));
      type(screen.getByLabelText("journal line"), "Walked home");
      fireEvent.blur(screen.getByLabelText("journal line"));
      await flush();
    },
    tells: "Couldn't save the line.",
    end: "dismiss the failure",
    comesBack: async () => {
      await go("/journal");
      expect(screen.getByText("Walked home")).toBeTruthy();
    },
  },
};

const between: [string, () => Promise<void>][] = [
  ["at once", async () => undefined],
  [
    "after each sheet",
    async () => {
      for (const [tab, open, close] of [
        ["/", "row Bins", "close the task"],
        ["/", "add task", "close capture"],
        ["/inbox", "add note", "close note capture"],
      ]) {
        await go(tab);
        await tap(open);
        expect(said()).toBe("");
        await tap(close);
        await sheetsGone();
      }
    },
  ],
  [
    "after a change of tab",
    async () => {
      for (const tab of ["/journal", "/inbox", "/"]) {
        await go(tab);
        expect(said()).not.toBe("");
      }
    },
  ],
  [
    "after a new read of the folder",
    async () => {
      await act(async () => queries.invalidateQueries());
      await flush();
    },
  ],
  [
    "after a restart",
    async () => {
      putDraftsAway();
      await start();
    },
  ],
];

beforeEach(async () => {
  cleanup();
  resetLane();
  sharedFakeAppFiles.reset();
  vault = createMemoryVault({
    "Tasks/Call.md": noteOf("Call"),
    "Tasks/Bins.md": noteOf("Bins"),
    "Inbox/Idea.md": "An idea",
  });
  vault.write = vault.create = async () => {
    throw new Error("disk full");
  };
  await start();
});

describe("drafts from before a draft held its failure", () => {
  it("say nothing of a save, and each comes back where it was typed", async () => {
    for (const [name, text] of Object.entries(DRAFTS_BEFORE_FAILURES)) {
      localStorage.setItem(name, text);
    }
    await start();

    expect(keptDrafts()).toHaveLength(5);
    expect(said()).toBe("");
    await owners["a capture"].comesBack();
    await owners["a new note"].comesBack();
    await go("/");
    await tap("row Call");
    expect(valueOf(screen.getByRole("textbox", { name: "Task name" }))).toBe("Call Dad");
    expect(valueOf(screen.getByRole("textbox", { name: "Note" }))).toBe("Ask about Sunday");
    await tap("close the task");
    await sheetsGone();
    expect(said()).toContain("Call Dad");
  });
});

const names = Object.keys(owners) as (keyof typeof owners)[];

describe("one save that fails, after a restart", () => {
  const entry = () =>
    screen.getAllByRole("alert").map((alert) => ({
      says: alert.textContent,
      offers: within(alert)
        .getAllByRole("button")
        .map((each) => each.getAttribute("aria-label")),
    }));

  it.each(names)("reads as it did before for %s", async (name) => {
    await owners[name].fail();
    const before = entry();
    putDraftsAway();
    await start();

    expect(before).toHaveLength(1);
    expect(entry()).toEqual(before);
  });

  const typeName = async () =>
    type(screen.getByRole("textbox", { name: "Task name" }), "Call Dad");
  const typeNote = async () => {
    await tap("edit note");
    type(screen.getByRole("textbox", { name: "Note" }), "Ask about Sunday");
    await tap("done with the note");
  };

  it.each([
    ["its name and then its note failed", [typeName, typeNote, () => tap("retry save")]],
    ["its note and then its name failed", [typeNote, typeName]],
  ])("names a task as typed when %s", async (_when, steps) => {
    await tap("row Call");
    for (const each of steps) {
      await each();
    }
    await tap("close the task");
    await sheetsGone();
    const before = entry();
    putDraftsAway();
    await start();

    expect(keptDrafts().filter(({ failure }) => failure != null)).toHaveLength(2);
    expect(before[0].says).toContain("Call Dad");
    expect(entry()).toEqual(before);
  });

  it.each(names.filter((name) => name !== "a Journal line"))(
    "says nothing for %s that was typed and never sent",
    async (name) => {
      await owners[name].fail();
      for (const [key, text] of Object.entries(localStorage)) {
        if (key.startsWith("monkey-tasks-draft-")) {
          localStorage.setItem(key, JSON.stringify({ ...JSON.parse(text), failure: undefined }));
        }
      }
      putDraftsAway();
      await start();

      expect(keptDrafts()).toHaveLength(1);
      expect(said()).toBe("");
    },
  );
});

describe("two saves that fail", () => {
  const pairs = names.flatMap((first) =>
    names.filter((second) => second !== first).map((second) => [first, second] as const),
  );

  it.each(pairs)("tells of %s, and then %s, until each one ends", async (first, second) => {
    const [older, newer] = [owners[first], owners[second]];
    const oneOf = (all: (typeof older)[]) => all.filter(({ tells }) => said().includes(tells));
    const savesAgainOnItsOwn = first === "a Journal line";
    await older.fail();
    expect(said()).toContain(older.tells);
    await newer.fail();
    for (const [when, happen] of between) {
      await happen();
      expect(said(), when).toContain("1 more not saved.");
      expect(oneOf(savesAgainOnItsOwn ? [older, newer] : [newer]), when).toHaveLength(1);
    }

    const [shown] = oneOf([older, newer]);
    const next = shown === newer ? older : newer;
    await press(shown.end);
    expect(oneOf([older, newer])).toEqual([next]);
    expect(said()).not.toContain("more not saved.");
    await press(next.end);
    expect(said()).toBe("");
    await older.comesBack();
    await newer.comesBack();
  });
});
