import "@/testing/reduced-motion";
import * as React from "react";
import { parseFrontmatter } from "@mzt-tang-athena/schemas";
import { QueryClientProvider, type QueryClient } from "@tanstack/react-query";
import { Alert } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  MEMORY_ROOT,
  createMemoryVault,
  type MemoryVault,
} from "@/lib/vault/adapters/memory";
import { VaultProvider, useVault } from "@/lib/vault/vault-provider";
import { keepDraft, keptDrafts, type Draft } from "@/lib/drafts/draft-file";
import { startReturn } from "@/lib/drafts/returning";
import { makeQueryClient } from "@/lib/react-query";
import { OverlayHost } from "@/components/ui/overlay-host";
import { UnsavedProvider } from "@/components/unsaved/unsaved-provider";
import { pressWhenReady } from "@/testing/press";
import { TasksProvider } from "@/stores/tasks/tasks-provider";
import type { AlertAction } from "@/lib/alerts/actions";
import { performAlertPress } from "@/stores/tasks/alert-actions";
import { useTaskEditor } from "@/hooks/use-task-editor";
import { sharedFakeAppFiles } from "@/testing/fake-app-files";
import { useStoreSnapshot, type StoreSnapshot } from "@/testing/store-snapshot";
import { TaskEditorProvider } from "./task-editor-provider";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const phone = vi.hoisted(() => ({ copied: [] as string[], copyFails: false }));

vi.mock("expo-clipboard", () => ({
  setStringAsync: async (text: string) => {
    if (phone.copyFails) {
      throw new Error("no clipboard");
    }
    phone.copied.push(text);
    return true;
  },
}));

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
  return { File: files.File, Directory: files.Directory, Paths: { document: files.document } };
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

const PATH = "Tasks/Call.md";
const CALL = `${MEMORY_ROOT}/${PATH}`;
const BINS_PATH = "Tasks/Bins.md";
const BINS = `${MEMORY_ROOT}/${BINS_PATH}`;
const titled = '---\nkind: "[[tasks]]"\ncreated: 2026-10-20T09:00\ntitle: Call\n---\n\nBody.\n';
const untitled = titled.replace("title: Call\n", "");
const bins = titled.replace("title: Call\n", "title: Bins\n");

type MeasuredView = {
  measureInWindow: (done: (...frame: [number, number, number, number]) => void) => void;
};

let vault: MemoryVault;
let queries: QueryClient;
let store: StoreSnapshot;

async function flush(turns = 8): Promise<void> {
  await act(async () => {
    for (let turn = 0; turn < turns; turn += 1) {
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  });
}

function Open() {
  const editor = useTaskEditor();
  const { grant } = useVault();
  const snapshot = useStoreSnapshot();
  React.useEffect(() => {
    store = snapshot;
  });
  return (
    <>
      <button onClick={() => void grant()}>choose a folder</button>
      <button onClick={() => editor.open(CALL)}>open task</button>
      <button onClick={() => editor.open(BINS)}>open the bins</button>
    </>
  );
}

async function start(): Promise<void> {
  cleanup();
  startReturn();
  const client = makeQueryClient();
  queries = client;
  const defaults = client.getDefaultOptions();
  client.setDefaultOptions({ ...defaults, queries: { ...defaults.queries, retry: false } });
  await act(async () => {
    render(
      <GestureHandlerRootView style={{ flex: 1 }}>
        <QueryClientProvider client={client}>
          <VaultProvider adapter={vault}>
            <TasksProvider>
              <OverlayHost>
                <UnsavedProvider>
                  <TaskEditorProvider>
                    <Open />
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

const press = async (name: string | RegExp) => {
  await pressWhenReady(name);
  await flush();
};
const keepMine = () => press(/^keep mine/);
const useTheirs = () => press(/^use theirs/);
const question = () => screen.getByRole("alert").textContent ?? "";
const nameField = () => screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Task name" });
const noteField = () => screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Note" });
const type = (field: HTMLElement, value: string) => fireEvent.change(field, { target: { value } });
const noteEditor = () => screen.queryByRole("dialog", { name: "Note" });
const saveNote = async () => {
  await press("done with the note");
  await waitFor(() => expect(noteEditor()).toBeNull());
};
const deleteTask = async () => {
  (screen.getByTestId("task-menu-anchor") as unknown as MeasuredView).measureInWindow = (done) =>
    done(0, 400, 44, 44);
  await press("task menu");
  fireEvent.click(screen.getByText("Delete"));
  await flush();
};
const file = (path = PATH) => vault.hooks.read(path) ?? "";
const wait = (ms: number) => act(async () => void (await new Promise((done) => setTimeout(done, ms))));
const settle = () => wait(1100);
const readAgain = async () => {
  await act(async () => queries.invalidateQueries());
  await flush();
};
const openIfShut = async () =>
  void (screen.queryByRole("dialog", { name: "Task" }) ?? (await press("open task")));
const holdWrites = () => {
  const { promise, resolve } = Promise.withResolvers<void>();
  const { write } = vault;
  vault.write = async (uri, text) => {
    await promise;
    return write(uri, text);
  };
  return async () => {
    vault.write = write;
    resolve();
    await flush();
  };
};
const setVault = async (files: Record<string, string>) => {
  vault.hooks.reset(files);
  await readAgain();
};

async function openTask(text = titled): Promise<void> {
  vault = createMemoryVault({ [PATH]: text });
  await start();
  await press("open task");
}

async function typeName(value: string, text = titled): Promise<void> {
  await openTask(text);
  type(nameField(), value);
}

async function typeNote(value: string): Promise<void> {
  await openTask();
  await press(/note/);
  type(noteField(), value);
}

beforeEach(() => {
  sharedFakeAppFiles.reset();
  phone.copied = [];
  phone.copyFails = false;
});

afterEach(async () => {
  await flush();
});

describe("the rename warning", () => {
  it("stays quiet after Use theirs, and shows with the first real rename", async () => {
    const warned = vi.spyOn(Alert, "alert").mockImplementation(() => undefined);
    await openTask(untitled);
    const finished = untitled.replace("created:", "completed: 2026-11-02T10:00\ncreated:");
    vault.hooks.write(PATH, finished);
    await press("edit note");
    type(noteField(), "Mine.");
    await saveNote();
    type(nameField(), "Call Dad");
    await useTheirs();

    expect(file()).toBe(finished);
    expect(warned).not.toHaveBeenCalled();
    type(nameField(), "Call Dad");
    fireEvent.blur(nameField());
    await flush();
    expect(warned).toHaveBeenCalledTimes(1);
    expect(file("Tasks/Call Dad.md")).toBe(finished);
    warned.mockRestore();
  });
});

describe("a typed name", () => {
  it("comes back in the sheet, and the note stays as it was", async () => {
    await typeName("Call Dad");
    await start();

    expect(nameField().value).toBe("Call Dad");
    expect(file()).toBe(titled);
  });

  it("saves when the returned sheet closes, and does not come back again", async () => {
    await typeName("Call Dad");
    await start();
    await press("close the task");

    await waitFor(() => expect(file()).toContain("title: Call Dad"));
    expect(keptDrafts()).toEqual([]);
    await start();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("comes back on a second restart", async () => {
    await typeName("Call Dad");
    await start();
    await settle();
    await start();

    expect(nameField().value).toBe("Call Dad");
  });

  it("opens once when the start after it is cut short", async () => {
    await typeName("Call Dad");
    await start();
    await start();
    expect(screen.queryByRole("dialog")).toBeNull();

    await press("open task");
    expect(nameField().value).toBe("Call Dad");
  });

  it.each(["Call", "  "])("keeps no draft once it is back to %j", async (text) => {
    await typeName("Call Dad");
    type(nameField(), text);

    expect(keptDrafts()).toEqual([]);
  });

  it("asks nothing when another device changed only the due date", async () => {
    await typeName("Call Dad");
    vault.hooks.write(PATH, titled.replace("title:", "due: 2026-11-02\ntitle:"));
    await start();
    await press("close the task");

    await waitFor(() => expect(file()).toContain("title: Call Dad"));
    expect(file()).toContain("due: 2026-11-02");
  });

  it("refuses the first save when another device changed the name", async () => {
    await typeName("Call Dad");
    const theirs = titled.replace("title: Call", "title: Call Gran");
    vault.hooks.write(PATH, theirs);
    await start();
    expect(nameField().value).toBe("Call Dad");
    fireEvent.blur(nameField());
    await flush();

    expect(await screen.findByText("Not saved.")).toBeTruthy();
    expect(file()).toBe(theirs);
    await keepMine();
    await waitFor(() => expect(file()).toContain("title: Call Dad"));
    expect(keptDrafts()).toEqual([]);
  });

  it("goes when the note already holds it", async () => {
    await typeName("Call Dad");
    vault.hooks.write(PATH, titled.replace("title: Call", "title: Call Dad"));
    await start();

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(keptDrafts()).toEqual([]);
  });

  it("goes when its rename landed before the kill", async () => {
    await typeName("Call Dad", untitled);
    vault.hooks.reset({ "Tasks/Call Dad.md": untitled });
    await start();

    expect(screen.queryByRole("alert")).toBeNull();
    expect(keptDrafts()).toEqual([]);
  });

  it("goes with a save that lands after its task reopens", async () => {
    await typeName("Call Dad");
    vault.hooks.setLatency(40);
    fireEvent.click(screen.getByRole("button", { name: "close the task" }));
    fireEvent.click(screen.getByRole("button", { name: "open task" }));
    await waitFor(() => expect(file()).toContain("title: Call Dad"));

    await waitFor(() => expect(keptDrafts()).toEqual([]));
    expect(nameField().value).toBe("Call Dad");
  });

  it("saves over the app's own earlier save, typed while that one ran", async () => {
    await typeName("Call Dad");
    vault.hooks.setLatency(40);
    fireEvent.blur(nameField());
    type(nameField(), "Call Gran");
    await waitFor(() => expect(file()).toContain("title: Call Dad"));
    vault.hooks.setLatency(0);
    await flush();
    await start();
    expect(nameField().value).toBe("Call Gran");
    await press("close the task");

    await waitFor(() => expect(file()).toContain("title: Call Gran"));
    expect(keptDrafts()).toEqual([]);
  });

  it("does not come back over its own save", async () => {
    await typeName("Call Dad");
    vault.hooks.setLatency(40);
    fireEvent.click(screen.getByRole("button", { name: "close the task" }));
    startReturn();
    await waitFor(() => expect(file()).toContain("title: Call Dad"));
    vault.hooks.setLatency(0);
    await start();

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(keptDrafts()).toEqual([]);
  });

  it("comes back when it was typed back to the saved name during a save", async () => {
    await typeName("Call Dad");
    vault.hooks.setLatency(40);
    fireEvent.blur(nameField());
    type(nameField(), "Call");
    await waitFor(() => expect(file()).toContain("title: Call Dad"));
    vault.hooks.setLatency(0);
    await flush();
    await start();
    expect(nameField().value).toBe("Call");
    await press("close the task");

    await waitFor(() => expect(file()).toBe(titled));
    expect(keptDrafts()).toEqual([]);
  });

  it("stays when its task reopens during an earlier save", async () => {
    await typeName("Call Dad");
    const release = holdWrites();
    fireEvent.blur(nameField());
    type(nameField(), "Call");
    await press("close the task");
    await press("open task");
    expect(file()).toBe(titled);

    expect(keptDrafts().map(({ fields }) => "text" in fields && fields.text)).toEqual(["Call"]);
    await release();
    await waitFor(() => expect(keptDrafts()).toEqual([]));
    expect(file()).toBe(titled);
  });

  it("survives an emptied field when its save failed", async () => {
    await typeName("Call Dad");
    vault.hooks.failNext("write", "Call.md");
    fireEvent.blur(nameField());
    await flush();
    type(nameField(), "");
    fireEvent.blur(nameField());
    expect(nameField().value).toBe("Call Dad");
    await start();

    expect(nameField().value).toBe("Call Dad");
  });

  const startDuringSave = async (failing: boolean) => {
    await typeName("Call Dad");
    if (failing) {
      vault.hooks.failNext("write", "Call.md");
    }
    const release = holdWrites();
    await press("close the task");
    await start();
    expect(file()).toBe(titled);
    expect(screen.queryByRole("dialog")).toBeNull();
    await release();
    await wait(100);
  };

  it("stays saved when the app starts again during its save", async () => {
    await startDuringSave(false);

    expect(file()).toContain("title: Call Dad");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(keptDrafts()).toEqual([]);
  });

  it("comes back when the app starts again during a save that fails", async () => {
    await startDuringSave(true);

    expect(file()).toBe(titled);
    expect(nameField().value).toBe("Call Dad");
  });

  it("shows the newest of two, and the older one waits for its turn", async () => {
    await typeName("Call Gran");
    const [newest] = keptDrafts() as Draft<"task-name">[];
    const fields = { ...newest.fields, text: "Call Dad" };
    keepDraft({ ...newest, id: newest.id - 1, fields });
    await start();
    expect(nameField().value).toBe("Call Gran");
    await press("close the task");
    await waitFor(() => expect(file()).toContain("title: Call Gran"));

    await press("open task");
    expect(nameField().value).toBe("Call Dad");
    fireEvent.blur(nameField());
    expect(await screen.findByText("Not saved.")).toBeTruthy();
    expect(file()).toContain("title: Call Gran");
  });

  it("goes with a deleted task, and so does an older one", async () => {
    await typeName("Call Gran");
    const [newest] = keptDrafts();
    keepDraft({ ...newest, id: newest.id - 1 });
    await deleteTask();

    expect(keptDrafts()).toEqual([]);
  });

  it("opens once, not again after the next good read", async () => {
    await typeName("Call Dad");
    await start();
    vault.hooks.failNext("write", "Call.md");
    await press("close the task");
    expect(screen.queryByRole("dialog")).toBeNull();
    vault.hooks.failNext("list", "Tasks");
    await readAgain();
    await readAgain();

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(keptDrafts()).toHaveLength(1);
  });

  it("asks nothing for another field once the note holds it", async () => {
    await typeName("Call Dad");
    await start();
    await start();
    await setVault({ [PATH]: titled.replace("title: Call", "title: Call Dad") });
    await press("open task");
    await press(/note/);
    type(noteField(), "Ask about Sunday");
    await saveNote();

    expect(file()).toContain("Ask about Sunday");
    expect(screen.queryByText("Not saved.")).toBeNull();
    expect(keptDrafts()).toEqual([]);
  });

  it("asks first when the app cannot tell what the note held", async () => {
    await typeName("Call Dad");
    const [draft] = keptDrafts() as Draft<"task-name">[];
    keepDraft({ ...draft, fields: { ...draft.fields, base: "" } });
    await start();
    fireEvent.blur(nameField());

    expect(await screen.findByText("Not saved.")).toBeTruthy();
    expect(file()).toBe(titled);
  });

  it("stays when the task cannot be deleted", async () => {
    await typeName("Call Dad");
    vault.hooks.failNext("remove", "Call.md");
    await deleteTask();
    expect(await screen.findByText("The task could not be deleted.")).toBeTruthy();
    await press("open task");

    expect(nameField().value).toBe("Call Dad");
  });

  it("stays in the app when its save fails", async () => {
    await typeName("Call Dad");
    vault.hooks.failNext("write", "Call.md");
    fireEvent.blur(nameField());
    await flush();
    await start();

    expect(nameField().value).toBe("Call Dad");
    expect(file()).toBe(titled);
  });
});

describe("a typed note", () => {
  it("comes back in the note editor over the sheet", async () => {
    await typeNote("Ask about Sunday");
    await start();

    expect(screen.getByRole("dialog", { name: "Task" })).toBeTruthy();
    expect(noteField().value).toBe("Ask about Sunday");
    expect(file()).toBe(titled);

    await press("done with the note");
    await waitFor(() => expect(file()).toContain("Ask about Sunday"));
    expect(keptDrafts()).toEqual([]);
  });

  it("comes back when it is emptied", async () => {
    await typeNote("");
    await start();

    expect(noteField().value).toBe("");
  });

  it("comes back when it was typed back to the saved note during a save", async () => {
    await typeNote("Ask about Sunday");
    const release = holdWrites();
    await saveNote();
    fireEvent.click(screen.getByRole("button", { name: /note/ }));
    type(noteField(), "Body.");
    expect(file()).toBe(titled);
    await release();
    await waitFor(() => expect(file()).toContain("Ask about Sunday"));
    await flush();
    await start();

    expect(noteField().value).toBe("Body.");
  });

  it("stays shut when its save failed and the task reopens", async () => {
    await typeNote("Ask about Sunday");
    vault.hooks.failNext("write", "Call.md");
    await saveNote();
    await press("close the task");
    await press("open task");

    expect(screen.getByText("Not saved.")).toBeTruthy();
    expect(noteEditor()).toBeNull();
    await press(/note/);
    expect(noteField().value).toBe("Ask about Sunday");
  });

  it("stays when a task made at the same minute holds the same note", async () => {
    await typeNote("Ask about Sunday");
    vault.hooks.reset({ [BINS_PATH]: bins.replace("Body.", "Ask about Sunday") });
    await start();

    expect(screen.getByRole("alert").textContent).toContain("Ask about Sunday");
  });

  it("follows the task to its new uri after a rename", async () => {
    vault = createMemoryVault({ [PATH]: untitled });
    vi.stubGlobal("alert", () => undefined);
    await start();
    await press("open task");
    vault.hooks.setLatency(30);
    type(nameField(), "Call Dad");
    fireEvent.click(screen.getByRole("button", { name: /note/ }));
    type(noteField(), "Ask about Sunday");
    await waitFor(() => expect(file("Tasks/Call Dad.md")).not.toBe(""));
    await waitFor(() =>
      expect(keptDrafts().map(({ kind, fields }) => [kind, "uri" in fields && fields.uri])).toEqual([
        ["task-note", `${MEMORY_ROOT}/Tasks/Call Dad.md`],
      ]),
    );
    vault.hooks.setLatency(0);
    await start();

    expect(noteField().value).toBe("Ask about Sunday");
  });
});

describe("a tick whose save fails", () => {
  const failTick = async () => {
    vault.hooks.failNext("write", "Call.md");
    await press("mark done");
    expect(await screen.findByText("Not saved.")).toBeTruthy();
  };

  it("shows the newest name, not the one that came back", async () => {
    await typeName("Call Dad");
    await start();
    type(nameField(), "Call Gran");
    await failTick();

    expect(nameField().value).toBe("Call Gran");
    await press("close the task");
    expect(file()).toBe(titled);
  });

  it("leaves a saved note alone", async () => {
    await typeNote("Ask about Sunday");
    await start();
    await saveNote();
    expect(file()).toContain("Ask about Sunday");
    await press(/note/);
    type(noteField(), "Ask about Monday");
    await saveNote();
    expect(file()).toContain("Ask about Monday");
    type(nameField(), "Call Dad");
    await failTick();

    expect(noteEditor()).toBeNull();
    await press(/note/);
    expect(noteField().value).toBe("Ask about Monday");
  });

  it("shows its own text after another task opened while it waited", async () => {
    vault = createMemoryVault({ [PATH]: titled, [BINS_PATH]: bins });
    await start();
    await press("open the bins");
    type(nameField(), "Bins tonight");
    await start();
    await start();
    await press("open task");
    type(nameField(), "Call Dad");
    vault.hooks.setLatency(40);
    vault.hooks.failNext("write", "Call.md");
    fireEvent.click(screen.getByRole("button", { name: "mark done" }));
    fireEvent.click(screen.getByRole("button", { name: "open the bins" }));
    expect(nameField().value).toBe("Bins tonight");

    expect(await screen.findByText("Not saved.")).toBeTruthy();
    expect(nameField().value).toBe("Call Dad");
    vault.hooks.setLatency(0);
    await press("open the bins");
    expect(nameField().value).toBe("Bins tonight");
    expect(file(BINS_PATH)).toBe(bins);
  });
});

describe("text whose task went and came back", () => {
  it("is in the sheet, and the message is over", async () => {
    await typeName("Call Dad");
    await setVault({});
    expect(screen.getByRole("alert")).toBeTruthy();
    await setVault({ [PATH]: titled });

    expect(screen.queryByRole("alert")).toBeNull();
    await press("open task");
    expect(nameField().value).toBe("Call Dad");
  });

  it("is over after a Discard, even when its save had failed", async () => {
    await typeName("Call Dad");
    vault.hooks.failNext("write", "Call.md");
    fireEvent.blur(nameField());
    await flush();
    await setVault({});
    await press("discard the unsaved text");
    await setVault({ [PATH]: titled });
    await press("open task");

    expect(nameField().value).toBe("Call");
    expect(screen.queryByText("Not saved.")).toBeNull();
  });

  it.each(["discard the unsaved text", "copy the unsaved text"])(
    "is over for the name after %s",
    async (action) => {
      await typeName("Call Dad");
      await setVault({});
      await press(action);
      await setVault({ [PATH]: titled });
      await press("open task");

      expect(nameField().value).toBe("Call");
      await press("close the task");
      expect(file()).toBe(titled);
    },
  );

  it.each(["discard the unsaved text", "copy the unsaved text"])(
    "is over for the note after %s",
    async (action) => {
      await typeNote("Ask about Sunday");
      await setVault({});
      await press(action);
      await setVault({ [PATH]: titled });
      await press("open task");

      expect(noteEditor()).toBeNull();
      await press("close the task");
      expect(file()).toBe(titled);
    },
  );
});

describe("a task that is gone", () => {
  const lost = async () => {
    await typeName("Call Dad");
    vault.hooks.reset({});
    await start();
  };

  it("says so and copies the text", async () => {
    await lost();
    expect(screen.getByRole("alert").textContent).toContain("Call Dad");

    await press("copy the unsaved text");
    expect(phone.copied).toEqual(["Call Dad"]);
    expect(keptDrafts()).toEqual([]);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("keeps the text when the copy fails", async () => {
    phone.copyFails = true;
    await lost();
    await press("copy the unsaved text");

    expect(screen.getByRole("alert")).toBeTruthy();
    expect(keptDrafts()).toHaveLength(1);
  });

  it("says so when the task is there but the editor cannot open it", async () => {
    await typeName("Call Dad");
    vault.hooks.write(PATH, titled.replace("title:", "due: soon\ntitle:"));
    await start();

    expect(screen.getByRole("alert").textContent).toContain("Call Dad");
  });

  it("asks about the name and the note one after the other", async () => {
    await typeName("Call Dad");
    vault.hooks.failNext("write", "Call.md");
    await press(/note/);
    type(noteField(), "Ask about Sunday");
    vault.hooks.reset({});
    await start();
    expect(screen.getByRole("alert").textContent).toContain("Ask about Sunday");
    await press("discard the unsaved text");
    expect(screen.getByRole("alert").textContent).toContain("Call Dad");
    await press("discard the unsaved text");

    expect(screen.queryByRole("alert")).toBeNull();
    expect(keptDrafts()).toEqual([]);
  });

  it("shows no old message over a task that opens", async () => {
    vault = createMemoryVault({ [PATH]: titled, [BINS_PATH]: bins });
    await start();
    await press("open the bins");
    await deleteTask();
    expect(await screen.findByText("Task deleted")).toBeTruthy();
    await press("open task");

    expect(screen.queryByText("Task deleted")).toBeNull();
  });

  it("stays beside the message of a delete", async () => {
    vault = createMemoryVault({ [PATH]: titled, [BINS_PATH]: bins });
    await start();
    await press("open task");
    type(nameField(), "Call Dad");
    vault.hooks.reset({ [BINS_PATH]: bins });
    await start();
    await press("open the bins");
    await deleteTask();
    expect(await screen.findByText("Task deleted")).toBeTruthy();
    expect(screen.getByRole("button", { name: "discard the unsaved text" })).toBeTruthy();
    await press("undo delete");

    expect(screen.getByRole("button", { name: "discard the unsaved text" })).toBeTruthy();
  });

  it("drops the text on Discard", async () => {
    await lost();
    await press("discard the unsaved text");

    expect(phone.copied).toEqual([]);
    expect(keptDrafts()).toEqual([]);
  });

  it("says nothing after a failed read", async () => {
    await typeName("Call Dad");
    cleanup();
    vault = createMemoryVault(
      { [PATH]: titled },
      { fail: (op) => (op === "list" ? new Error("no read") : null) },
    );
    await start();

    expect(screen.queryByRole("button", { name: "copy the unsaved text" })).toBeNull();
    expect(keptDrafts()).toHaveLength(1);
  });

  it("says so at once when it goes while its sheet is open", async () => {
    await typeName("Call Dad");
    vault.hooks.reset({});
    await act(async () => queries.invalidateQueries());
    await flush();

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByRole("alert").textContent).toContain("Call Dad");
  });

  it("waits while another vault folder is open", async () => {
    await typeName("Call Dad");
    cleanup();
    const [draft] = keptDrafts() as Draft<"task-name">[];
    const elsewhere = { folder: "memory://other", uri: "memory://other/Tasks/Call.md" };
    keepDraft({ ...draft, fields: { ...draft.fields, ...elsewhere } });
    await start();

    expect(screen.queryByRole("button", { name: "copy the unsaved text" })).toBeNull();
    expect(keptDrafts()).toHaveLength(1);
  });
});

describe("every way out of a draft, then every way back to the sheet", () => {
  type Field = {
    kind: Draft["kind"];
    saved: string;
    typed: string;
    newer: string;
    type: (text: string) => Promise<void>;
    save: () => Promise<void>;
    shown: () => Promise<string>;
    stored: () => string | undefined;
    changeAnother: () => Promise<void>;
  };
  let failing = false;
  const openNote = async () => void (noteEditor() ?? (await press("edit note")));
  const finishNote = async () => void (noteEditor() && (await saveNote()));

  const name: Field = {
    kind: "task-name",
    saved: "Call",
    typed: "Call Dad",
    newer: "Call Gran",
    type: async (text) => void type(nameField(), text),
    save: async () => {
      fireEvent.blur(nameField());
      await flush();
    },
    shown: async () => nameField().value,
    stored: () => /^title: (.*)$/m.exec(file())?.[1],
    changeAnother: async () => {
      await openNote();
      type(noteField(), "Bring the keys");
      await finishNote();
    },
  };
  const note: Field = {
    kind: "task-note",
    saved: "Body.",
    typed: "Ask about Sunday",
    newer: "Ask about Monday",
    type: async (text) => {
      await openNote();
      type(noteField(), text);
    },
    save: finishNote,
    shown: async () => {
      await openNote();
      return noteField().value;
    },
    stored: () => file().split("---\n")[2]?.trim(),
    changeAnother: async () => {
      await finishNote();
      type(nameField(), "Call Mum");
    },
  };

  type End = {
    shows: "saved" | "typed" | "newer";
    draft: "goes" | "stays";
    run: (field: Field) => Promise<void>;
  };
  const ends: Record<string, End> = {
    "is saved": { shows: "typed", draft: "goes", run: (field) => field.save() },
    "is typed back": { shows: "saved", draft: "goes", run: (field) => field.type(field.saved) },
    "is discarded": {
      shows: "saved",
      draft: "goes",
      run: async () => {
        await setVault({ [BINS_PATH]: bins });
        await press("discard the unsaved text");
        await setVault({ [PATH]: titled, [BINS_PATH]: bins });
      },
    },

    "goes with its task, which Undo restores": {
      shows: "saved",
      draft: "goes",
      run: async () => {
        await deleteTask();
        await press("undo delete");
      },
    },
    "is saved by another device": {
      shows: "typed",
      draft: "goes",
      run: (field) =>
        setVault({ [PATH]: titled.replace(field.saved, field.typed), [BINS_PATH]: bins }),
    },
    "fails to save": {
      shows: "typed",
      draft: "stays",
      run: async (field) => {
        failing = true;
        await field.save();
        failing = false;
      },
    },
    "gets newer text": { shows: "newer", draft: "stays", run: (field) => field.type(field.newer) },
    "is left alone": { shows: "typed", draft: "stays", run: async () => undefined },
  };

  const mounts: Record<string, (field: Field) => Promise<void>> = {
    "a close and an open": async () => {
      await openIfShut();
      await finishNote();
      await press("close the task");
      await press("open task");
    },
    "a restart": async () => {
      await start();
      await openIfShut();
    },
    "a tick that fails": async (field) => {
      await openIfShut();
      failing = true;
      await field.changeAnother();
      await press("mark done");
      failing = false;
      expect(await screen.findByText("Not saved.")).toBeTruthy();
    },
    "another task": async () => {
      await openIfShut();
      await press("open the bins");
      expect(nameField().value).toBe("Bins");
      await press("open task");
    },
    "the task leaving and coming back": async () => {
      await openIfShut();
      const files = vault.hooks.files();
      await setVault({ [BINS_PATH]: bins });
      await setVault(files);
      await press("open task");
    },
    "a reopen during a save": async (field) => {
      await openIfShut();
      await finishNote();
      const before = file();
      const release = holdWrites();
      await field.changeAnother();
      await press("close the task");
      await press("open task");
      expect(file()).toBe(before);
      await release();
      await waitFor(() => expect(file()).not.toBe(before));
      await flush();
    },
    "the folder switching away and back": async () => {
      await openIfShut();
      folder = `${MEMORY_ROOT}/Other`;
      await press("choose a folder");
      expect(screen.queryByRole("dialog", { name: "Task" })).toBeNull();
      folder = MEMORY_ROOT;
      await press("choose a folder");
      await openIfShut();
    },
  };
  let folder = MEMORY_ROOT;

  const pairs = [name, note].flatMap((field) =>
    Object.keys(ends).flatMap((end) => Object.keys(mounts).map((mount) => ({ field, end, mount }))),
  );
  const openCall = async () => {
    failing = false;
    folder = MEMORY_ROOT;
    const memory = createMemoryVault(
      { [PATH]: titled, [BINS_PATH]: bins, "Other/Tasks/Else.md": bins },
      { fail: (op) => (failing && op === "write" ? new Error("no write") : null) },
    );
    vault = { ...memory, requestRoot: async () => folder };
    await start();
    await press("open task");
  };

  it("keeps one draft when a failed save outlives a folder switch and gets newer text", async () => {
    await openCall();
    type(nameField(), "Call Dad");
    await ends["fails to save"].run(name);
    await mounts["the folder switching away and back"](name);
    type(nameField(), "Call Gran");
    await name.save();

    expect(file()).toContain("title: Call Gran");
    expect(keptDrafts()).toEqual([]);
  });

  it.each(pairs)("$field.kind $end, then $mount", async ({ field, end, mount }) => {
    await openCall();
    await field.type(field.typed);
    await start();
    expect(await field.shown()).toBe(field.typed);

    await ends[end].run(field);
    const kinds = () => keptDrafts().map(({ kind }) => kind);
    if (ends[end].draft === "stays") {
      expect(kinds()).toContain(field.kind);
      expect(file()).toBe(titled);
    }

    await mounts[mount](field);

    const text = field[ends[end].shows];
    expect(await field.shown()).toBe(text);
    if (ends[end].draft === "goes") {
      expect(kinds()).not.toContain(field.kind);
      await finishNote();
      await press("close the task");
      expect(field.stored()).toBe(text);
    }
  });
});

describe("a change from another device", () => {
  const deed = [
    "---",
    'kind: "[[deeds]]"',
    'status: "[[active]]"',
    "created: 2026-10-20T09:00",
    "title: Call",
    "due: 2026-11-02",
    "recurrence: FREQ=WEEKLY",
    'list: "[[Home]]"',
    "reminders:",
    "  - 2026-11-02T08:00",
    "mood: fine",
    "---",
    "",
    "Body.",
    "",
    "## Reference",
    "",
    "[[Phone book]]",
    "",
  ].join("\n");
  const listNote = '---\nkind: "[[lists]]"\ncreated: 2026-10-20\n---\n';
  const files = {
    [PATH]: deed,
    "Dock/Home.md": listNote,
    "Dock/Work.md": listNote,
    "Dock/Away.md": listNote,
  };
  type Note = Record<string, unknown>;
  const present = (note: Note): Note =>
    Object.fromEntries(Object.entries(note).filter(([, value]) => value != null));
  const noteIn = (text: string): Note => {
    const { values, body } = parseFrontmatter("", text);
    return present({ ...values, body });
  };
  const merged = (...parts: Note[]): Note => present(Object.assign({}, ...parts));
  const pick = async (tile: string, choice: string | RegExp) => {
    await press(tile);
    await press(choice);
  };
  const tomorrow = () => {
    const day = new Date();
    day.setDate(day.getDate() + 1);
    const two = (part: number) => String(part).padStart(2, "0");
    return `${day.getFullYear()}-${two(day.getMonth() + 1)}-${two(day.getDate())}`;
  };
  const bodyWith = (text: string, link = "Phone book") =>
    `\n${text}\n\n## Reference\n\n[[${link}]]\n`;

  type Edit = { mine: Note; theirs: Note; change: (text: string) => string; edit: () => Promise<void> };
  const fields: Record<string, Edit> = {
    name: {
      mine: { title: "Call Dad" },
      theirs: { title: "Call Gran" },
      change: (text) => text.replace("title: Call", "title: Call Gran"),
      edit: async () => {
        type(nameField(), "Call Dad");
        fireEvent.blur(nameField());
        await flush();
      },
    },
    kind: {
      mine: { kind: "[[tasks]]", status: null },
      theirs: { kind: "[[quests]]", status: null },
      change: (text) => text.replace("[[deeds]]", "[[quests]]").replace(/status: .*\n/, ""),
      edit: () => pick("change kind: Kind Deed", "Task"),
    },
    status: {
      mine: { status: "[[someday]]" },
      theirs: { status: "[[backlog]]" },
      change: (text) => text.replace("[[active]]", "[[backlog]]"),
      edit: () => pick("change status", "Someday"),
    },
    due: {
      mine: { due: tomorrow() },
      theirs: { due: "2026-11-09" },
      change: (text) => text.replace("due: 2026-11-02", "due: 2026-11-09"),
      edit: async () => {
        await pick("change due date", "Tomorrow");
        await press("done with the date");
      },
    },
    repeat: {
      mine: { recurrence: "FREQ=DAILY" },
      theirs: { recurrence: "FREQ=YEARLY" },
      change: (text) => text.replace("FREQ=WEEKLY", "FREQ=YEARLY"),
      edit: () => pick("change repeat", /^Daily/),
    },
    list: {
      mine: { list: "[[Work]]" },
      theirs: { list: "[[Away]]" },
      change: (text) => text.replace("[[Home]]", "[[Away]]"),
      edit: () => pick("change list, Home", "Work"),
    },
    reminders: {
      mine: { reminders: null },
      theirs: { reminders: ["2026-11-02T08:00", "2026-11-02T10:00"] },
      change: (text) => text.replace("T08:00\n", "T08:00\n  - 2026-11-02T10:00\n"),
      edit: () => press("clear reminders"),
    },
    "alert weight": {
      mine: { "alert weight": "harsh" },
      theirs: { "alert weight": "harsh" },
      change: (text) => text.replace("mood:", "alert weight: harsh\nmood:"),
      edit: async () => {
        await press("change alerts");
        fireEvent.click(screen.getByRole("switch", { name: "alarm" }));
        await flush();
      },
    },
    note: {
      mine: { body: bodyWith("Ask about Sunday") },
      theirs: { body: bodyWith("Ask about Monday") },
      change: (text) => text.replace("Body.", "Ask about Monday"),
      edit: async () => {
        await press("edit note");
        type(noteField(), noteField().value.replace("Body.", "Ask about Sunday"));
        await saveNote();
      },
    },
    reference: {
      mine: { body: "\nBody.\n" },
      theirs: { body: bodyWith("Body.", "Address book") },
      change: (text) => text.replace("[[Phone book]]", "[[Address book]]"),
      edit: () => press("remove reference Phone book"),
    },
  };
  const names = Object.keys(fields);
  const pairs = names.flatMap((mine) => names.map((theirs) => ({ mine, theirs })));
  const heldTogether = [
    ["kind", "status"],
    ["note", "reference"],
  ];
  const clashes = ({ mine, theirs }: { mine: string; theirs: string }) =>
    (mine === theirs && mine !== "alert weight") ||
    (mine !== theirs && heldTogether.some((pair) => pair.includes(mine) && pair.includes(theirs)));

  const openDeed = async () => {
    vault = createMemoryVault(files);
    await start();
    await press("open task");
  };

  it.each(pairs.filter((pair) => !clashes(pair)))(
    "to the $theirs stays when the user changes the $mine",
    async ({ mine, theirs }) => {
      await openDeed();
      vault.hooks.write(PATH, fields[theirs].change(deed));
      await fields[mine].edit();

      expect(screen.queryByText("Not saved.")).toBeNull();
      expect(noteIn(file())).toEqual(merged(noteIn(deed), fields[theirs].theirs, fields[mine].mine));
    },
  );

  it.each(pairs.filter(clashes))(
    "to the $theirs asks first when the user changes the $mine, and Keep mine keeps the rest",
    async ({ mine, theirs }) => {
      await openDeed();
      const another = mine === "due" ? "list" : "due";
      const theirNote = fields[another].change(fields[theirs].change(deed));
      vault.hooks.write(PATH, theirNote);
      await fields[mine].edit();

      expect(await screen.findByText("Not saved.")).toBeTruthy();
      expect(file()).toBe(theirNote);
      await keepMine();

      expect(screen.queryByText("Not saved.")).toBeNull();
      const kind = mine === "status" ? { kind: "[[deeds]]" } : {};
      expect(noteIn(file())).toEqual(
        merged(noteIn(deed), fields[another].theirs, fields[theirs].theirs, kind, fields[mine].mine),
      );
    },
  );

  it.each(pairs.filter(clashes))(
    "to the $theirs stays byte for byte when the user changes the $mine and takes theirs",
    async ({ mine, theirs }) => {
      await openDeed();
      const theirNote = fields[theirs].change(deed);
      vault.hooks.write(PATH, theirNote);
      await fields[mine].edit();
      await useTheirs();

      expect(screen.queryByText("Not saved.")).toBeNull();
      expect(file()).toBe(theirNote);
      expect(keptDrafts()).toEqual([]);
      await press("close the task");
      expect(file()).toBe(theirNote);
    },
  );

  const nameClash = async (mine = "Call Dad") => {
    await openDeed();
    const theirNote = deed.replace("title: Call", "title: Call Gran");
    vault.hooks.write(PATH, theirNote);
    type(nameField(), mine);
    fireEvent.blur(nameField());
    await flush();
    return theirNote;
  };

  it("shows both names, and the note keeps theirs until the user picks", async () => {
    const theirNote = await nameClash();

    expect(question()).toContain("Mine: Call Dad");
    expect(question()).toContain("Theirs: Call Gran");
    expect(file()).toBe(theirNote);
    await useTheirs();
    expect(nameField().value).toBe("Call Gran");
  });

  it.each(["name", "note"])("never brings a %s back after Use theirs and a restart", async (field) => {
    await openDeed();
    const theirNote = fields[field].change(deed);
    vault.hooks.write(PATH, theirNote);
    await fields[field].edit();
    expect(keptDrafts()).toHaveLength(1);
    await useTheirs();
    await start();

    expect(keptDrafts()).toEqual([]);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(file()).toBe(theirNote);
  });

  it("asks about a returned name, and Use theirs ends it", async () => {
    await typeName("Call Dad");
    const theirNote = titled.replace("title: Call", "title: Call Gran");
    vault.hooks.write(PATH, theirNote);
    await start();
    fireEvent.blur(nameField());
    await flush();
    expect(question()).toContain("Mine: Call Dad");
    await useTheirs();

    expect(nameField().value).toBe("Call Gran");
    expect(keptDrafts()).toEqual([]);
    expect(file()).toBe(theirNote);
  });

  it("asks about a returned note, and leaves a returned name alone", async () => {
    await typeName("Call Dad");
    vault.hooks.failNext("write", "Call.md");
    await press("edit note");
    type(noteField(), "Ask about Sunday");
    const theirNote = titled.replace("Body.", "Ask about Monday");
    vault.hooks.write(PATH, theirNote);
    await start();
    await saveNote();
    expect(question()).toContain("Theirs: Ask about Monday");
    await useTheirs();

    expect(file()).toContain("Ask about Monday");
    expect(nameField().value).toBe("Call Dad");
    await press("close the task");
    expect(file()).toBe(theirNote.replace("title: Call", "title: Call Dad"));
  });

  it.each([
    ["Keep mine", keepMine, "Call Dad"],
    ["Use theirs", useTheirs, "Call Gran"],
  ])("saves a list picked while the name waits, after %s", async (_label, answer, name) => {
    const theirNote = await nameClash();
    await fields.list.edit();
    expect(file()).toBe(theirNote);
    await answer();

    expect(noteIn(file())).toEqual(merged(noteIn(deed), { title: name }, fields.list.mine));
  });

  const noteClash = async (before: string, mine: string, theirs: string) => {
    const withNote = (text: string) => titled.replace("Body.", text);
    await openTask(withNote(before));
    vault.hooks.write(PATH, withNote(theirs));
    await press("edit note");
    type(noteField(), mine);
    await saveNote();
  };

  it("leaves Reference lines of the other device in the note", async () => {
    const refs = (note: string, ...lines: string[]) => [note, "", "## Reference", "", "[[Gran]]", ...lines].join("\n");
    const added = ["https://example.com/theirs", "door code 4411"];
    await noteClash(refs("Body."), refs("Mine."), refs("Body.", ...added));

    expect(question()).toContain("Mine: Mine.Theirs: Body.");
    await keepMine();
    expect(file()).toBe(titled.replace("Body.", refs("Mine.", ...added)));
    expect(keptDrafts()).toEqual([]);
    await start();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("shows a Reference line that both devices changed", async () => {
    const page = (at: number) => `Body.\n\n## Reference\n\nsee page ${at}`;
    await noteClash(page(1), page(9), page(2));

    expect(question()).toContain("ReferenceMine: see page 9Theirs: see page 2");
  });

  it("keeps Reference lines of the other device while the user types on", async () => {
    const refs = (note: string, ...lines: string[]) => [note, "", "## Reference", "", "[[Gran]]", ...lines].join("\n");
    await noteClash(refs("Body."), refs("Mine."), refs("Body.", "door code 4411"));
    const release = holdWrites();
    await keepMine();
    await press("edit note");
    type(noteField(), refs("Mine too."));
    await saveNote();
    await release();
    await flush();

    expect(file()).toContain("door code 4411");
    expect(question()).toContain("Mine: Mine too.");
    await keepMine();
    expect(file()).toBe(titled.replace("Body.", refs("Mine too.", "door code 4411")));
  });

  const paragraphs = (first: string, second: string, third: string) =>
    [
      `${first} the blue folder and the spare keys, then park behind the hall near the gate.`,
      `Ask ${second} about the ramp, the lift and the chairs for the back of the room.`,
      `The door code is ${third}, and the desk closes at noon, so ring before you set off.`,
    ].join("\n\n");

  it("shows a paragraph that the other device added below my change", async () => {
    const before = paragraphs("Bring", "Sam", "1234");
    await noteClash(before, paragraphs("Take", "Sam", "1234"), `${before}\n\nDOOR CODE IS 4411`);

    expect(question()).toContain("DOOR CODE IS 4411");
  });

  it("counts the differences left out, and one tap shows them", async () => {
    await noteClash(paragraphs("Bring", "Sam", "1234"), paragraphs("Take", "Ann", "1111"), paragraphs("Fetch", "Kim", "4411"));

    expect(question()).toContain("Kim");
    expect(question()).not.toContain("4411");
    await press("Show 1 more difference");
    expect(question()).toContain("The door code is 4411, and the desk closes at noon, so ring before you set off.");
    await press("Show less");
    expect(question()).not.toContain("4411");
    await press("Show 1 more difference");
    await keepMine();
    expect(file()).toBe(titled.replace("Body.", paragraphs("Take", "Ann", "1111")));
  });

  it("shows the line breaks of two notes with the same words", async () => {
    await noteClash("milk", "milk eggs", "milk\neggs");

    expect(question()).toContain("Mine: milk eggs");
    expect(question()).toContain("Theirs: \nmilk¶\neggs");
  });

  it("saves every letter typed before Keep mine", async () => {
    await nameClash();
    type(nameField(), "Call Dad at noon");
    await keepMine();

    expect(file()).toContain("title: Call Dad at noon");
    expect(keptDrafts()).toEqual([]);
  });

  it("drops every letter typed before Use theirs", async () => {
    const theirNote = await nameClash();
    type(nameField(), "Call Dad at noon");
    await useTheirs();
    fireEvent.blur(nameField());
    await press("close the task");

    expect(file()).toBe(theirNote);
    expect(keptDrafts()).toEqual([]);
  });

  it("keeps a name typed while Use theirs runs", async () => {
    const theirNote = await nameClash();
    await fields.list.edit();
    const release = holdWrites();
    fireEvent.click(screen.getByRole("button", { name: /^use theirs/ }));
    type(nameField(), "Call Mum");
    await release();
    expect(nameField().value).toBe("Call Mum");
    expect(keptDrafts()).toHaveLength(1);
    fireEvent.blur(nameField());
    await flush();

    expect(noteIn(file())).toEqual(
      merged(noteIn(theirNote), { title: "Call Mum" }, fields.list.mine),
    );
  });

  it("asks no second time about a note typed while Use theirs runs, after a restart", async () => {
    await openDeed();
    vault.hooks.write(PATH, fields.note.change(deed));
    await fields.note.edit();
    await fields.list.edit();
    const release = holdWrites();
    fireEvent.click(screen.getByRole("button", { name: /^use theirs/ }));
    await press("edit note");
    type(noteField(), "Ask about Friday");
    await release();
    await start();
    expect(noteField().value).toBe("Ask about Friday");
    await saveNote();

    expect(screen.queryByRole("alert")).toBeNull();
    expect(noteIn(file())).toEqual(
      merged(noteIn(deed), fields.list.mine, { body: "\nAsk about Friday\n" }),
    );
  });

  it.each([
    ["Keep mine", keepMine],
    ["Use theirs", useTheirs],
  ])("asks again with the newest name when it moved before %s", async (_label, answer) => {
    await nameClash();
    const latest = deed.replace("title: Call", "title: Call Mum");
    vault.hooks.write(PATH, latest);
    await answer();

    expect(question()).toContain("Mine: Call Dad");
    expect(question()).toContain("Theirs: Call Mum");
    expect(file()).toBe(latest);
    await keepMine();
    expect(file()).toBe(deed.replace("title: Call", "title: Call Dad"));
  });

  it("asks once for each field when a second one moves before Use theirs", async () => {
    await nameClash();
    await fields.list.edit();
    const both = fields.list.change(fields.name.change(deed));
    vault.hooks.write(PATH, both);
    await useTheirs();
    expect(question()).toContain("Theirs: Away");
    expect(question()).not.toContain("Call Gran");
    await useTheirs();

    expect(screen.queryByText("Not saved.")).toBeNull();
    expect(file()).toBe(both);
  });

  it("does what the user picked when the save after Use theirs fails and Retry runs", async () => {
    const theirNote = await nameClash();
    await fields.list.edit();
    vault.hooks.failNext("write", "Call.md");
    await useTheirs();
    expect(question()).toContain("The file did not change. Retry writes it again.");
    expect(file()).toBe(theirNote);
    await press("retry save");

    expect(noteIn(file())).toEqual(merged(noteIn(theirNote), fields.list.mine));
    expect(keptDrafts()).toEqual([]);
  });

  const due = (text: string) => text.replace("title:", "due: 2026-11-02\ntitle:");
  const asEvergreen = (text: string) =>
    text.replace("[[tasks]]", "[[series]]").replace("title:", 'makes: "[[tasks]]"\ntitle:');
  const tied: Record<string, { from: string; theirs: string; edit: () => Promise<void> }> = {
    "a date, under a new evergreen here": {
      from: titled,
      theirs: due(titled),
      edit: () => pick("change kind: Kind Task", "Evergreen"),
    },
    "an evergreen, under a new date here": {
      from: titled,
      theirs: asEvergreen(titled),
      edit: async () => {
        await pick("add due date", "Tomorrow");
        await press("done with the date");
      },
    },
    "a quest, under a date cleared here": {
      from: due(titled),
      theirs: due(titled).replace("[[tasks]]", "[[quests]]"),
      edit: () => press("clear due date"),
    },
    "no date, under a new quest here": {
      from: due(titled),
      theirs: titled,
      edit: () => pick("change kind: Kind Task", "Quest"),
    },
    "a status, under a new task kind here": {
      from: deed,
      theirs: fields.status.change(deed),
      edit: fields.kind.edit,
    },
  };
  it.each(Object.keys(tied))("to %s, stays whole after Use theirs", async (name) => {
    const { from, theirs, edit } = tied[name];
    await openTask(from);
    vault.hooks.write(PATH, theirs);
    await edit();
    expect(screen.getByText("Not saved.")).toBeTruthy();
    await useTheirs();

    expect(screen.queryByText("Not saved.")).toBeNull();
    expect(file()).toBe(theirs);
  });

  it("to a date keeps a list cleared here when a new evergreen gives way", async () => {
    await openTask(deed);
    vault.hooks.write(PATH, fields.due.change(deed));
    vault.hooks.failNext("write", "Call.md");
    await fields.note.edit();
    await pick("change kind: Kind Deed", "Evergreen");
    await useTheirs();

    expect(noteIn(file())).toEqual(
      merged(noteIn(deed), fields.due.theirs, fields.note.mine),
    );
  });

  const known: Record<string, () => Promise<void>> = {
    "not read yet": async () => undefined,
    "read by the app": readAgain,
  };
  const ways: Record<string, { run: () => Promise<void>; fails: boolean; done: boolean }> = {
    "the tick": { run: () => press("mark done"), fails: false, done: true },
    "a close": { run: () => press("close the task"), fails: false, done: false },
    "a Retry": {
      run: async () => {
        await press("close the task");
        await press("open task");
        expect(screen.getByText("Not saved.")).toBeTruthy();
        await press("retry save");
      },
      fails: true,
      done: false,
    },
  };
  const probes = Object.keys(ways).flatMap((way) =>
    Object.keys(known).flatMap((read) => [false, true].map((blurred) => ({ way, read, blurred }))),
  );
  it.each(probes)(
    "that adds a due date, $read, stays after $way on a typed name (blurred: $blurred)",
    async ({ way, read, blurred }) => {
      await typeName("Call Dad");
      vault.hooks.write(PATH, due(titled));
      await known[read]();
      if (ways[way].fails) {
        vault.hooks.failNext("write", "Call.md");
      }
      if (blurred) {
        fireEvent.blur(nameField());
        await flush();
      }
      await ways[way].run();

      await waitFor(() => expect(file()).toContain("title: Call Dad"));
      await flush();
      expect(file()).toContain("due: 2026-11-02");
      expect(/^completed: /m.test(file())).toBe(ways[way].done);
      expect(screen.queryByText("Not saved.")).toBeNull();
      expect(keptDrafts()).toEqual([]);
    },
  );

  const refuses = async (kept: string) => {
    expect(await screen.findByText("Not saved.")).toBeTruthy();
    expect(file()).toBe(kept);
  };

  it("shows in the sheet once the user's own change saves", async () => {
    await typeName("Call Dad");
    vault.hooks.write(PATH, due(titled));
    fireEvent.blur(nameField());
    await flush();

    expect(screen.getByRole("button", { name: "change due date" })).toBeTruthy();
    await press("close the task");
    await press("open task");
    expect(screen.getByRole("button", { name: "change due date" })).toBeTruthy();
  });

  it("to parts the editor does not know stays byte for byte", async () => {
    const odd = titled
      .replace("title:", "# by hand\nmood: 'fine'\naliases: [ring, phone]\ntitle:")
      .replace("Body.", "Body.  \n\n%% hidden %%\n\n```\n---\n```");
    await openTask(odd);
    const newer = odd.replace("mood: 'fine'", "mood:   'good'\nweather:\n    wind: 3");
    vault.hooks.write(PATH, newer);
    type(nameField(), "Call Dad");
    fireEvent.blur(nameField());
    await flush();

    expect(file()).toBe(newer.replace("title: Call", "title: Call Dad"));
  });

  it("asks again on Retry when that field changed once more", async () => {
    await typeName("Call Dad");
    vault.hooks.write(PATH, titled.replace("title: Call", "title: Call Gran"));
    fireEvent.blur(nameField());
    await flush();
    const latest = titled.replace("title: Call", "title: Call Mum");
    vault.hooks.write(PATH, latest);
    await keepMine();
    await refuses(latest);
    await keepMine();

    expect(file()).toBe(titled.replace("title: Call", "title: Call Dad"));
  });

  it("asks first when it gives a date to a task the user makes an evergreen", async () => {
    await openTask();
    const dated = due(titled);
    vault.hooks.write(PATH, dated);
    await pick("change kind: Kind Task", "Evergreen");
    await refuses(dated);
    await keepMine();

    expect(noteIn(file())).toEqual({
      ...noteIn(titled),
      kind: "[[series]]",
      makes: "[[tasks]]",
    });
  });

  it("asks first when it makes an evergreen of a task the user gives a date", async () => {
    await openTask();
    const evergreen = titled.replace("[[tasks]]", "[[series]]").replace("title:", "makes: \"[[tasks]]\"\ntitle:");
    vault.hooks.write(PATH, evergreen);
    await pick("add due date", "Tomorrow");
    await press("done with the date");
    await refuses(evergreen);
    await keepMine();

    expect(noteIn(file())).toEqual({ ...noteIn(titled), due: tomorrow() });
  });

  it("asks first when it makes a quest of a task whose date the user clears", async () => {
    await openTask(due(titled));
    const quest = due(titled).replace("[[tasks]]", "[[quests]]");
    vault.hooks.write(PATH, quest);
    await press("clear due date");
    await refuses(quest);
    await keepMine();

    expect(file()).toBe(titled);
  });

  it("asks first when it clears the date of a task the user makes a quest", async () => {
    await openTask(due(titled));
    vault.hooks.write(PATH, titled);
    await pick("change kind: Kind Task", "Quest");
    await refuses(titled);
    await keepMine();

    expect(noteIn(file())).toEqual({ ...noteIn(due(titled)), kind: "[[quests]]" });
  });

  it("to the due date stays when a returned name asks first and then saves", async () => {
    await typeName("Call Dad");
    const theirs = due(titled).replace("title: Call", "title: Call Gran");
    vault.hooks.write(PATH, theirs);
    await start();
    fireEvent.blur(nameField());
    await refuses(theirs);
    await keepMine();

    expect(file()).toBe(due(titled).replace("title: Call", "title: Call Dad"));
    expect(keptDrafts()).toEqual([]);
  });

  it("to the note still asks after the name saved and the app started again", async () => {
    await typeNote("Ask about Sunday");
    const theirs = titled.replace("Body.", "Ask about Monday");
    vault.hooks.write(PATH, theirs);
    await start();
    type(nameField(), "Call Dad");
    fireEvent.blur(nameField());
    await flush();
    const named = theirs.replace("title: Call", "title: Call Dad");
    expect(file()).toBe(named);
    await settle();
    await start();
    expect(noteField().value).toBe("Ask about Sunday");
    await saveNote();

    await refuses(named);
  });

  const mergeDuringSave = async (theirs: string, during: () => void | Promise<void>) => {
    vault.hooks.write(PATH, theirs);
    const release = holdWrites();
    await pick("change list, Main", "Work");
    await during();
    expect(file()).toBe(theirs);
    await release();
    await waitFor(() => expect(file()).toContain("[[Work]]"));
    await flush();
  };
  const openListed = async () => {
    vault = createMemoryVault({ ...files, [PATH]: titled });
    await start();
    await press("open task");
  };

  it("asks first when it lands under a date the user picks during a save", async () => {
    await openListed();
    await mergeDuringSave(due(titled), async () => {
      await pick("add due date", "Tomorrow");
      await press("done with the date");
    });

    expect(await screen.findByText("Not saved.")).toBeTruthy();
    expect(file()).toContain("due: 2026-11-02");
  });

  it("to the name leaves the name the user is typing in its field", async () => {
    await openListed();
    await mergeDuringSave(titled.replace("title: Call", "title: Call Gran"), () => {
      type(nameField(), "Call Dad");
    });
    expect(nameField().value).toBe("Call Dad");
    fireEvent.blur(nameField());

    expect(await screen.findByText("Not saved.")).toBeTruthy();
    expect(file()).toContain("title: Call Gran");
  });

  it("to the note stays when the note editor closes with nothing typed", async () => {
    await openListed();
    await mergeDuringSave(titled.replace("Body.", "Ask about Monday"), () => press("edit note"));
    expect(noteField().value).toBe("Ask about Monday");
    await saveNote();

    expect(file()).toContain("Ask about Monday");
    expect(screen.queryByText("Not saved.")).toBeNull();
  });

  it("to the note shows when the note editor opens again after a save here", async () => {
    await openListed();
    await press("edit note");
    type(noteField(), "Ask about Sunday");
    await saveNote();
    await mergeDuringSave(file().replace("Ask about Sunday", "Ask about Monday"), () => {});
    await press("edit note");

    expect(noteField().value).toBe("Ask about Monday");
  });

  it("to the blank lines around a note asks nothing of a returned one", async () => {
    vault = createMemoryVault({ [PATH]: titled });
    await start();
    await press("open task");
    await press("edit note");
    type(noteField(), "Ask about Sunday");
    vault.hooks.write(PATH, titled.replace("Body.", "Body.\n\n"));
    await settle();
    await start();
    await saveNote();

    expect(screen.queryByText("Not saved.")).toBeNull();
    expect(file()).toContain("Ask about Sunday");
  });

  it("keeps the note's own blank lines when the note editor closes with nothing typed", async () => {
    const spaced = titled.replace("Body.", "\n\nBody.\n\n");
    vault = createMemoryVault({ [PATH]: spaced });
    await start();
    await press("open task");
    await press("edit note");
    await saveNote();

    expect(file()).toBe(spaced);
  });

  const pressReminder = (action: AlertAction) => async () => {
    await act(async () => {
      await performAlertPress(vault, {
        uri: CALL,
        action,
        name: "Call",
        key: `press-${action.kind}`,
        at: Date.now(),
      });
    });
    await flush();
  };
  const inTheApp = (work: () => Promise<unknown> | undefined) => async () => {
    await act(async () => void (await work()));
    await flush();
  };
  const row = (uri = CALL) => {
    const found = store.tasks.find((task) => task.uri === uri);
    if (found == null) {
      throw new Error(`no row for ${uri}`);
    }
    return found;
  };
  const writeCall = (change: (text: string) => string) => async () =>
    vault.hooks.write(PATH, change(file()));
  const completed = "completed: 2026-11-02T10:00\n";
  const buttons: Record<string, () => Promise<void>> = {
    "Done on the reminder": pressReminder({ kind: "done" }),
    "Didn't do on the reminder": pressReminder({ kind: "drop" }),
    "Later on the reminder": pressReminder({ kind: "reschedule", target: "2026-11-02T18:00" }),
    "Tomorrow on the reminder": pressReminder({ kind: "reschedule", target: "2026-11-03T08:00" }),
  };
  const changesUnderTheSheet: Record<string, () => Promise<void>> = {
    ...buttons,
    "a tick elsewhere in the app": inTheApp(() => store.toggle(row())),
    "a completion on another device": writeCall((text) =>
      text.replace("[[active]]", "[[done]]").replace("mood:", `${completed}mood:`),
    ),
    "a completion with no status on another device": writeCall((text) =>
      text.replace("mood:", `${completed}mood:`),
    ),
    "a drag on the board": inTheApp(() => store.patch(row(), { status: "[[backlog]]" })),
    "a drag on the planner": inTheApp(() => store.patch(row(), { due: "2026-11-05" })),

    "a reorder": inTheApp(() => store.reorder([{ task: row(), order: 3 }])),
    "a capture of the same name": inTheApp(() => store.capture({ name: "Call" }, { kind: "main" })),
    "a delete and undo of another task": inTheApp(async () => {
      const deleted = await store.remove(row(BINS));
      await store.restore(deleted);
    }),
  };
  const keysOf: Record<string, string[]> = {
    name: ["title"],
    kind: ["kind", "status"],
    status: ["kind", "status"],
    due: ["due"],
    repeat: ["recurrence"],
    list: ["list"],
    reminders: ["reminders"],
    "alert weight": ["alert weight"],
    note: ["body"],
    reference: ["body"],
  };
  const endOf = (note: Note) =>
    note.completed != null ? "done" : note.status === "[[dropped]]" ? "dropped" : "open";
  const sameValue = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
  const openInSeries = () =>
    Object.entries(vault.hooks.files())
      .filter(([path]) => path.includes("/Call"))
      .filter(([, text]) => endOf(noteIn(text)) === "open")
      .map(([path]) => path);
  const openWith = async (text: string) => {
    vault = createMemoryVault({ ...files, [PATH]: text, [BINS_PATH]: bins });
    await start();
    await press("open task");
  };

  const everyPair = Object.keys(changesUnderTheSheet).flatMap((way) =>
    names.map((mine) => ({ way, mine })),
  );
  it.each(everyPair)(
    "by $way, then a change to the $mine, asks only when the two clash",
    async ({ way, mine }) => {
      await openWith(deed);
      await changesUnderTheSheet[way]();
      const theirText = file();
      const theirs = noteIn(theirText);
      const others = { ...vault.hooks.files(), [PATH]: "" };
      const opened = noteIn(deed);
      const asks =
        endOf(theirs) !== endOf(opened) ||
        keysOf[mine].some((key) => !sameValue(theirs[key], opened[key]));
      await fields[mine].edit();

      expect(screen.queryByText("Not saved.") != null).toBe(asks);
      const closedAs = endOf(theirs);
      const wouldOpenIt =
        (mine === "status" && closedAs !== "open") || (mine === "kind" && closedAs === "dropped");
      if (asks) {
        expect(file()).toBe(theirText);
        expect(screen.queryByRole("button", { name: /^keep mine/ }) == null).toBe(wouldOpenIt);
        await (wouldOpenIt ? useTheirs() : keepMine());
        expect(screen.queryByText("Not saved.")).toBeNull();
      }
      expect(noteIn(file())).toEqual(merged(theirs, wouldOpenIt ? {} : fields[mine].mine));
      expect(endOf(noteIn(file()))).toBe(closedAs);
      expect({ ...vault.hooks.files(), [PATH]: "" }).toEqual(others);
    },
  );

  const closings = Object.keys(changesUnderTheSheet).filter((way) =>
    /^(Done|Didn't do|a tick|a completion)/.test(way),
  );
  it.each(closings.flatMap((way) => names.map((mine) => ({ way, mine }))))(
    "by $way, then a change to the $mine and Use theirs, leaves every note as it was",
    async ({ way, mine }) => {
      await openWith(deed);
      await changesUnderTheSheet[way]();
      const before = vault.hooks.files();
      await fields[mine].edit();
      expect(question()).toMatch(/This task was (finished|dropped) after you opened it\./);
      expect(question()).not.toContain("Status");
      await useTheirs();

      expect(screen.queryByText("Not saved.")).toBeNull();
      expect(vault.hooks.files()).toEqual(before);
      expect(keptDrafts()).toEqual([]);
    },
  );

  it.each([
    ["finished", "a completion on another device"],
    ["dropped", "Didn't do on the reminder"],
  ])("that leaves a task %s takes the name here and never the status", async (_end, way) => {
    await openWith(deed);
    await changesUnderTheSheet[way]();
    const theirs = noteIn(file());
    await fields.status.edit();
    await fields.name.edit();
    await keepMine();

    expect(noteIn(file())).toEqual(merged(theirs, fields.name.mine));
  });

  it("that finishes a task keeps it finished when the user picks Dropped", async () => {
    await openWith(deed);
    await changesUnderTheSheet["a completion on another device"]();
    const before = file();
    await pick("change status", "Dropped");
    expect(screen.queryByRole("button", { name: /^keep mine/ })).toBeNull();
    await useTheirs();

    expect(file()).toBe(before);
  });

  it("that finishes a task keeps it finished when the user makes it a deed", async () => {
    await openWith(titled);
    const theirs = titled.replace("created:", `${completed}created:`);
    vault.hooks.write(PATH, theirs);
    await pick("change kind: Kind Task", "Deed");
    expect(screen.queryByRole("button", { name: /^keep mine/ })).toBeNull();
    await useTheirs();

    expect(file()).toBe(theirs);
  });

  it("that finishes a task and is then undone asks again before Use theirs drops the name", async () => {
    await openWith(deed);
    await writeCall((text) => text.replace("mood:", `${completed}mood:`))();
    await fields.name.edit();
    vault.hooks.write(PATH, deed);
    await useTheirs();

    expect(question()).toContain("It is open again now.");
    await keepMine();
    expect(file()).toBe(deed.replace("title: Call", "title: Call Dad"));
  });

  it("that finishes a task leaves its status free once the user has seen it finished", async () => {
    await openWith(deed);
    await changesUnderTheSheet["a completion on another device"]();
    await fields.name.edit();
    await useTheirs();
    await pick("change status", "Someday");

    expect(noteIn(file())).toEqual(merged(noteIn(deed), fields.status.mine));
  });

  const dated = (kind: string, ...lines: string[]) =>
    ["---", `kind: "[[${kind}]]"`, "created: 2026-10-20T09:00", "title: Call", "due: 2026-11-02", ...lines, "---", "", "Body.", ""].join("\n");
  const repeats = "recurrence: FREQ=WEEKLY";
  const series: Record<string, string> = {
    "one-off task": dated("tasks"),
    "one-off deed": dated("deeds", 'status: "[[active]]"'),
    "repeating task": dated("tasks", repeats),
    "repeating quest": dated("quests", repeats),
    "repeating deed": dated("deeds", 'status: "[[active]]"', repeats),
  };
  const repeating = (kind: string) => series[kind].includes(repeats);

  const presses = Object.keys(series).flatMap((kind) =>
    ["not read yet", "read by the app"].flatMap((read) =>
      [false, true].map((blurred) => ({ kind, read, blurred })),
    ),
  );
  it.each(presses)(
    "by Done on the reminder of a $kind, $read, stays done when a name is typed and the circle tapped (blurred: $blurred)",
    async ({ kind, read, blurred }) => {
      await openWith(series[kind]);
      await changesUnderTheSheet["Done on the reminder"]();
      await known[read]();
      const after = vault.hooks.files();
      type(nameField(), "Call Dad");
      if (blurred) {
        fireEvent.blur(nameField());
        await flush();
      }
      await press(/^mark (not )?done$/);

      expect(screen.getByText("Not saved.")).toBeTruthy();
      expect(vault.hooks.files()).toEqual(after);
      await keepMine();

      expect(noteIn(file())).toEqual({ ...noteIn(after[PATH]), title: "Call Dad" });
      expect(openInSeries()).toHaveLength(repeating(kind) ? 1 : 0);
      expect(keptDrafts()).toEqual([]);
    },
  );

  const ends: Record<string, (() => Promise<void>) | null> = {
    open: null,
    done: buttons["Done on the reminder"],
    dropped: buttons["Didn't do on the reminder"],
  };
  const alsoSplitsOnMain = ({ kind, seen, disk, typed }: Record<string, unknown>) =>
    (typed === true && seen === disk && disk !== "open" && repeating(String(kind))) ||
    (typed === false && seen !== "done" && disk === "dropped" && kind === "repeating quest");
  const ticks = Object.keys(series)
    .flatMap((kind) =>
      Object.keys(ends).flatMap((seen) =>
        Object.keys(ends).flatMap((disk) =>
          [false, true].map((typed) => ({ kind, seen, disk, typed })),
        ),
      ),
    )
    .filter((tick) => !alsoSplitsOnMain(tick));
  it.each(ticks)(
    "that leaves a $kind $disk under a sheet that shows it $seen gives the circle what the user saw (typed: $typed)",
    async ({ kind, seen, disk, typed }) => {
      const inState: Record<string, Record<string, string>> = {};
      for (const [end, reach] of Object.entries(ends)) {
        vault = createMemoryVault({ ...files, [PATH]: series[kind] });
        await reach?.();
        inState[end] = vault.hooks.files();
      }
      vault = createMemoryVault(inState[seen]);
      await start();
      await press("open task");
      for (const path of Object.keys(vault.hooks.files())) {
        if (inState[disk][path] == null) {
          await vault.remove(`${MEMORY_ROOT}/${path}`);
        }
      }
      Object.entries(inState[disk]).forEach(([path, text]) => vault.hooks.write(path, text));
      const before = vault.hooks.files();
      if (typed) {
        type(nameField(), "Call Dad");
      }
      const wanted = seen === "done" ? "open" : "done";
      await press(seen === "done" ? "mark not done" : "mark done");

      if (typed && seen !== disk) {
        expect(screen.getByText("Not saved.")).toBeTruthy();
        expect(vault.hooks.files()).toEqual(before);
        return;
      }
      expect(screen.queryByText("Not saved.")).toBeNull();
      if ((disk === "done") === (wanted === "done")) {
        expect(vault.hooks.files()).toEqual(before);
      }
      expect(noteIn(file()).completed != null).toBe(wanted === "done");
      const thisOneIsOpen = wanted === "open" && disk !== "dropped";
      expect(openInSeries()).toHaveLength(repeating(kind) || thisOneIsOpen ? 1 : 0);
    },
  );

  const leavesItOpen = Object.keys(changesUnderTheSheet).filter(
    (way) => !/^(Done|Didn't do|a tick|a completion)/.test(way),
  );
  it.each(leavesItOpen.flatMap((way) => [false, true].map((typed) => ({ way, typed }))))(
    "by $way stays on the note that the circle then marks done (typed: $typed)",
    async ({ way, typed }) => {
      await openWith(deed);
      await changesUnderTheSheet[way]();
      const theirs = noteIn(file());
      if (typed) {
        type(nameField(), "Call Dad");
      }
      await press("mark done");

      expect(screen.queryByText("Not saved.")).toBeNull();
      expect(noteIn(file())).toEqual({
        ...theirs,
        ...(typed ? { title: "Call Dad" } : {}),
        status: "[[done]]",
        completed: expect.any(String),
      });
    },
  );

  it.each(Object.keys(changesUnderTheSheet))(
    "by %s is what a delete takes and Undo puts back",
    async (way) => {
      await openWith(deed);
      await changesUnderTheSheet[way]();
      const before = vault.hooks.files();
      await deleteTask();
      expect(vault.hooks.files()).toEqual({ ...before, [PATH]: undefined });
      await press("undo delete");

      expect(vault.hooks.files()).toEqual(before);
    },
  );

  it.each(Object.keys(changesUnderTheSheet))(
    "by %s stays when the sheet closes with nothing typed",
    async (way) => {
      await openWith(deed);
      await changesUnderTheSheet[way]();
      const before = vault.hooks.files();
      await press("edit note");
      await saveNote();
      fireEvent.blur(nameField());
      await press("close the task");

      expect(vault.hooks.files()).toEqual(before);
      expect(screen.queryByText("Not saved.")).toBeNull();
    },
  );

  it("that completes a task and gives it the name the user typed asks nothing", async () => {
    await openTask();
    const theirs = titled
      .replace("title: Call", "title: Call Dad")
      .replace("created:", `${completed}created:`);
    vault.hooks.write(PATH, theirs);
    type(nameField(), "Call Dad");
    fireEvent.blur(nameField());
    await flush();

    expect(screen.queryByText("Not saved.")).toBeNull();
    expect(file()).toBe(theirs);
    expect(screen.getByRole("button", { name: "mark not done" })).toBeTruthy();
  });

  it("that completes a task asks before a note typed earlier goes onto it after a restart", async () => {
    await openWith(series["repeating task"]);
    await press("edit note");
    type(noteField(), "Ask about Sunday");
    await buttons["Done on the reminder"]();
    const after = vault.hooks.files();
    await settle();
    await start();
    await saveNote();

    expect(screen.getByText("Not saved.")).toBeTruthy();
    expect(vault.hooks.files()).toEqual(after);
    await keepMine();
    expect(noteIn(file())).toEqual({ ...noteIn(after[PATH]), body: "\nAsk about Sunday\n" });
  });
});
