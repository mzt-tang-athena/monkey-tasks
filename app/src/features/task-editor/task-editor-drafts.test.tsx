import * as React from "react";
import { QueryClientProvider, type QueryClient } from "@tanstack/react-query";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  MEMORY_ROOT,
  createMemoryVault,
  type MemoryVault,
} from "@/lib/vault/adapters/memory";
import { VaultProvider } from "@/lib/vault/vault-provider";
import { keepDraft, keptDrafts, type Draft } from "@/lib/drafts/draft-file";
import { startReturn } from "@/lib/drafts/returning";
import { makeQueryClient } from "@/lib/react-query";
import { OverlayHost } from "@/components/ui/overlay-host";
import { TasksProvider } from "@/stores/tasks/tasks-provider";
import { useTaskEditor } from "@/hooks/use-task-editor";
import { sharedFakeAppFiles } from "@/testing/fake-app-files";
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
const titled = '---\nkind: "[[tasks]]"\ncreated: 2026-10-20T09:00\ntitle: Call\n---\n\nBody.\n';
const untitled = titled.replace("title: Call\n", "");

let vault: MemoryVault;
let queries: QueryClient;

async function flush(turns = 8): Promise<void> {
  await act(async () => {
    for (let turn = 0; turn < turns; turn += 1) {
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  });
}

function Open() {
  const editor = useTaskEditor();
  return <button onClick={() => editor.open(CALL)}>open task</button>;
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

const press = async (name: string | RegExp) => {
  fireEvent.click(screen.getByRole("button", { name }));
  await flush();
};
const nameField = () => screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Task name" });
const noteField = () => screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Note" });
const type = (field: HTMLElement, value: string) => fireEvent.change(field, { target: { value } });
const file = (path = PATH) => vault.hooks.read(path) ?? "";
const settle = () => act(async () => void (await new Promise((done) => setTimeout(done, 1100))));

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
    await press("retry save");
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
