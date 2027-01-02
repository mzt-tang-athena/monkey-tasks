import "@/testing/reduced-motion";
import * as React from "react";
import * as fc from "fast-check";
import { QueryClientProvider, type QueryClient } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { OverlayHost } from "@/components/ui/overlay-host";
import { UnsavedProvider } from "@/components/unsaved/unsaved-provider";
import { pressWhenReady } from "@/testing/press";
import { useTaskEditor } from "@/hooks/use-task-editor";
import { isTaskDraft, keepDraft, keptDrafts, nextDraftId } from "@/lib/drafts/draft-file";
import { hideOpenDrafts, startReturn } from "@/lib/drafts/returning";
import { makeQueryClient } from "@/lib/react-query";
import { MEMORY_ROOT, createMemoryVault, type MemoryVault } from "@/lib/vault/adapters/memory";
import { VaultProvider, useVault } from "@/lib/vault/vault-provider";
import { TasksProvider } from "@/stores/tasks/tasks-provider";
import { sharedFakeAppFiles } from "@/testing/fake-app-files";
import { useStoreSnapshot, type StoreSnapshot } from "@/testing/store-snapshot";
import { writeCachedRows } from "@/stores/tasks/row-cache";
import { TaskEditorProvider } from "./task-editor-provider";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const phone = vi.hoisted(() => ({
  pendingId: (): string => "",
  copied: [] as string[],
  appState: [] as ((state: string) => void)[],
}));

vi.mock("@/stores/tasks/rows", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/stores/tasks/rows")>()),
  pendingId: () => phone.pendingId(),
}));
vi.mock("expo-clipboard", () => ({
  setStringAsync: async (text: string) => phone.copied.push(text) > 0,
}));
vi.mock("react-native", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-native")>()),
  Platform: { OS: "android", select: () => undefined },
  AppState: {
    addEventListener: (_event: string, listener: (state: string) => void) => {
      phone.appState.push(listener);
      return { remove: () => undefined };
    },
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

const noteOf = (title: string) =>
  `---\nkind: "[[tasks]]"\ncreated: 2026-10-20T09:00\ntitle: ${title}\n---\n\nBody.\n`;
const FILES = {
  "Tasks/Call.md": noteOf("Call"),
  "Tasks/Bins.md": noteOf("Bins"),
  "Tasks/Milk.md": noteOf("Milk"),
  "Other/Tasks/Else.md": noteOf("Else"),
  "Dock/Work.md": '---\nkind: "[[lists]]"\ncreated: 2026-10-20\n---\n',
};

let vault: MemoryVault;
let queries: QueryClient;
let store: StoreSnapshot;
let openRow: (id: string) => void;
let writeAgain: () => void;

const flush = (turns = 8) =>
  act(async () => {
    for (let turn = 0; turn < turns; turn += 1) {
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  });
const wait = (ms: number) =>
  act(async () => void (await new Promise((done) => setTimeout(done, ms))));

function Screen() {
  const editor = useTaskEditor();
  const { grant } = useVault();
  const snapshot = useStoreSnapshot();
  const { tasks } = snapshot;
  React.useEffect(() => {
    store = snapshot;
    openRow = editor.open;
  });

  return (
    <>
      <button onClick={() => void grant()}>choose a folder</button>
      <output aria-label="tasks">{tasks.map(({ name }) => name).join(", ")}</output>
      {["Call", "Bins", "Milk"].map((name) => (
        <button key={name} onClick={() => editor.open(`${MEMORY_ROOT}/Tasks/${name}.md`)}>
          {`row ${name}`}
        </button>
      ))}
    </>
  );
}

async function freshPendingId(): Promise<() => string> {
  vi.resetModules();
  return (await vi.importActual<typeof import("@/stores/tasks/rows")>("@/stores/tasks/rows"))
    .pendingId;
}

async function start({ retriesReads = true } = {}): Promise<void> {
  cleanup();
  phone.pendingId = await freshPendingId();
  startReturn();
  queries = makeQueryClient();
  if (!retriesReads) {
    const defaults = queries.getDefaultOptions();
    queries.setDefaultOptions({ ...defaults, queries: { ...defaults.queries, retry: false } });
  }
  await act(async () => {
    render(
      <GestureHandlerRootView style={{ flex: 1 }}>
        <QueryClientProvider client={queries}>
          <VaultProvider adapter={vault}>
            <TasksProvider>
              <OverlayHost>
                <UnsavedProvider>
                  <TaskEditorProvider>
                    <Screen />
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
const nameField = () => screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Task name" });
const sheet = () => screen.queryByRole("dialog", { name: "Task" });
const toast = () =>
  screen.queryAllByRole("alert").find((each) => !(sheet()?.contains(each) ?? false)) ?? null;
const said = () =>
  screen
    .queryAllByRole("alert")
    .filter((each) => !(sheet()?.contains(each) ?? false))
    .map((each) => each.textContent)
    .join(" | ");
const stored = (name: string) => vault.hooks.read(`Tasks/${name}.md`) ?? "";
const readAgain = async () => {
  await act(async () => queries.invalidateQueries());
  await flush();
};
const failWrites = () => {
  const { write, create } = vault;
  vault.write = async () => {
    throw new Error("disk full");
  };
  vault.create = async () => {
    throw new Error("disk full");
  };
  writeAgain = () => {
    vault.write = write;
    vault.create = create;
  };
};
const rename = async (task: string, name: string) => {
  await press(`row ${task}`);
  fireEvent.change(nameField(), { target: { value: name } });
  await press("close the task");
};
const deleteTask = async (task: string) => {
  await press(`row ${task}`);
  await deleteOpenTask();
};
const deleteOpenTask = async () => {
  (
    screen.getByTestId("task-menu-anchor") as unknown as {
      measureInWindow: (done: (...frame: number[]) => void) => void;
    }
  ).measureInWindow = (done) => done(0, 400, 44, 44);
  await press("task menu");
  fireEvent.click(screen.getByText("Delete"));
  await flush();
};

const edits = {
  "a name": {
    make: async () => fireEvent.change(nameField(), { target: { value: "Call Dad" } }),
    shows: () => expect(nameField().value).toBe("Call Dad"),
    lands: "title: Call Dad",
  },
  "a note": {
    make: async () => {
      await press(/note/);
      fireEvent.change(screen.getByRole("textbox", { name: "Note" }), {
        target: { value: "New body." },
      });
      await press("done with the note");
      await waitFor(() => expect(screen.queryByRole("dialog", { name: "Note" })).toBeNull());
    },
    shows: () => expect(within(sheet()!).getByText(/New body\./)).toBeTruthy(),
    lands: "New body.",
  },
  "a due date": {
    make: async () => {
      await press("add due date");
      await press("Tomorrow");
    },
    shows: () => expect(screen.getByRole("button", { name: "change due date" })).toBeTruthy(),
    lands: "due: ",
  },
  "a list": {
    make: async () => {
      await press(/^change list/);
      fireEvent.click(screen.getByRole("button", { name: "Work" }));
      await flush();
    },
    shows: () => expect(screen.getByRole("button", { name: "change list, Work" })).toBeTruthy(),
    lands: 'list: "[[Work]]"',
  },
};

beforeEach(async () => {
  sharedFakeAppFiles.reset();
  phone.copied = [];
  phone.appState = [];
  vault = createMemoryVault(FILES);
  await start();
});

afterEach(async () => {
  await flush();
});

describe("a save that fails after the sheet closes", () => {
  it.each(Object.entries(edits))(
    "of %s shows, and one tap brings it back with Retry",
    async (_kind, { make, shows, lands }) => {
      failWrites();
      await press("row Call");
      await make();
      await press("close the task");
      await waitFor(() => expect(sheet()).toBeNull());
      expect(said()).toContain("is not saved.");

      await press("open the unsaved task");
      shows();
      expect(toast()).toBeNull();
      expect(within(sheet()!).getByText("Not saved.")).toBeTruthy();

      writeAgain();
      await press("retry save");
      expect(stored("Call")).toContain(lands);
      await press("close the task");
      expect(toast()).toBeNull();
    },
  );

  it("shows as soon as a slow save fails", async () => {
    const { promise, reject } = Promise.withResolvers<void>();
    vault.write = () => promise;
    await rename("Call", "Call Dad");
    expect(toast()).toBeNull();

    reject(new Error("disk full"));
    await flush();
    expect(said()).toContain("Call Dad");
  });

  it("stays past the time of a short message, and while the app is in the background", async () => {
    failWrites();
    await rename("Call", "Call Dad");
    await act(async () => phone.appState.forEach((tell) => tell("background")));
    await wait(5_200);
    await act(async () => phone.appState.forEach((tell) => tell("active")));
    await flush();

    expect(said()).toContain("Call Dad");
  }, 10_000);

  it("shows again when the user closes the sheet and has not saved", async () => {
    failWrites();
    await rename("Call", "Call Dad");
    await press("open the unsaved task");
    await press("close the task");

    expect(said()).toContain("Call Dad");
  });

  it("counts two tasks, and brings back one after the other", async () => {
    failWrites();
    await rename("Call", "Call Dad");
    await rename("Bins", "Bins out");
    expect(said()).toContain("Bins outis not saved.1 more not saved.");

    await press("open the unsaved task");
    const first = nameField().value;
    writeAgain();
    await press("retry save");
    await press("close the task");
    const [second] = ["Call Dad", "Bins out"].filter((name) => name !== first);
    expect(said()).toContain(`${second}is not saved.`);

    await press("open the unsaved task");
    expect(nameField().value).toBe(second);
    await press("retry save");
    await press("close the task");
    expect(toast()).toBeNull();
    expect(stored("Call")).toContain("title: Call Dad");
    expect(stored("Bins")).toContain("title: Bins out");
  });

  it("waits while another task's sheet is open, then shows", async () => {
    const { promise, reject } = Promise.withResolvers<void>();
    vault.write = () => promise;
    await rename("Call", "Call Dad");
    await press("row Bins");
    reject(new Error("disk full"));
    await flush();
    expect(toast()).toBeNull();

    await press("close the task");
    expect(said()).toContain("Call Dad");
  });

  it("goes when the user discards it, and so does the typed text", async () => {
    failWrites();
    await rename("Call", "Call Dad");
    await press("discard the unsaved change");
    expect(toast()).toBeNull();
    expect(keptDrafts()).toEqual([]);

    writeAgain();
    await press("row Call");
    expect(nameField().value).toBe("Call");
  });

  it("goes when the note comes to hold the change", async () => {
    failWrites();
    await rename("Call", "Call Dad");
    expect(said()).toContain("Call Dad");
    vault.hooks.write("Tasks/Call.md", noteOf("Call Dad"));
    await readAgain();

    expect(toast()).toBeNull();
    expect(keptDrafts()).toEqual([]);
  });

  it("goes when the note comes to hold the change under another task's sheet", async () => {
    failWrites();
    await rename("Call", "Call Dad");
    await press("row Bins");
    vault.hooks.write("Tasks/Call.md", noteOf("Call Dad"));
    await readAgain();
    await press("close the task");

    expect(toast()).toBeNull();
  });

  it("goes when the note comes to hold the change under the task's own sheet", async () => {
    failWrites();
    await rename("Call", "Call Dad");
    await press("open the unsaved task");
    vault.hooks.write("Tasks/Call.md", noteOf("Call Dad"));
    await readAgain();
    await press("close the task");

    expect(toast()).toBeNull();
  });

  it("says nothing of a task while its delete runs", async () => {
    failWrites();
    await rename("Call", "Call Dad");
    const { remove } = vault;
    const held = Promise.withResolvers<void>();
    vault.remove = async (uri) => {
      await held.promise;
      return remove(uri);
    };
    await deleteTask("Call");
    expect(stored("Call")).not.toBe("");
    expect(said()).not.toContain("is not saved.");

    held.resolve();
    await flush(20);
    expect(stored("Call")).toBe("");
    expect(said()).not.toContain("is not saved.");
  });

  it("tells a task once when its name and its note both failed", async () => {
    failWrites();
    await press("row Call");
    await edits["a name"].make();
    await edits["a note"].make();
    await press("close the task");
    await start();
    await start();
    await start();

    expect(keptDrafts()).toHaveLength(2);
    expect(said()).toContain("is not saved.");
    expect(said()).not.toContain("more not saved.");
  });

  it("drops one task's change on two quick taps of Discard", async () => {
    failWrites();
    await rename("Call", "Call Dad");
    await rename("Bins", "Bins out");
    await press("discard the unsaved change");
    fireEvent.click(screen.getByRole("button", { name: "discard the unsaved change" }));
    await flush();

    expect(said()).toContain("Call Dad");
    expect(keptDrafts()).toHaveLength(1);
  });

  it("takes the next press once the message has been up for a moment", async () => {
    failWrites();
    await rename("Call", "Call Dad");
    await rename("Bins", "Bins out");
    await press("discard the unsaved change");
    await press("discard the unsaved change");

    expect(toast()).toBeNull();
    expect(keptDrafts()).toEqual([]);
  });

  it("names the task that failed last, not the one opened last", async () => {
    failWrites();
    await rename("Call", "Call Dad");
    await rename("Bins", "Bins out");
    await press("row Call");
    await press("retry save");
    await press("close the task");

    expect(said()).toContain("Call Dad");
  });

  it("does not blame a typed name for a linked note whose removal failed", async () => {
    vault.hooks.write("Tasks/Call.md", `${noteOf("Call")}\n## Reference\n\n[[Phone book]]\n`);
    await readAgain();
    await press("row Call");
    fireEvent.change(nameField(), { target: { value: "Call Dad" } });
    failWrites();
    await press("remove reference Phone book");
    expect(within(sheet()!).getByText("Not saved.")).toBeTruthy();

    expect(keptDrafts().map(({ failure }) => failure)).toEqual([undefined]);
  });

  it("shows no message for a tick whose save fails, because the sheet comes back", async () => {
    failWrites();
    await press("row Call");
    fireEvent.change(nameField(), { target: { value: "Call Dad" } });
    await press("mark done");

    expect(nameField().value).toBe("Call Dad");
    expect(toast()).toBeNull();
  });
});

const restart = async () => {
  hideOpenDrafts();
  await start();
};

describe("a failed save after a restart", () => {
  it("tells of the newer text, and of no failed save, once Retry lands", async () => {
    failWrites();
    await rename("Call", "Call Dad");
    writeAgain();
    await press("row Call");
    const gate = Promise.withResolvers<void>();
    const { write } = vault;
    vault.write = async (uri, text) => {
      await gate.promise;
      return write(uri, text);
    };
    await press("retry save");
    fireEvent.change(nameField(), { target: { value: "Ring the vet" } });
    gate.resolve();
    await flush();
    expect(stored("Call")).toContain("title: Call Dad");
    await restart();

    expect(keptDrafts()).toHaveLength(1);
    expect(said()).toContain("Call Dadhas text that is not saved.Ring the vet");
  });

  it("tells of text that was returning when the folder cannot be read", async () => {
    await press("row Call");
    fireEvent.change(nameField(), { target: { value: "Call Dad" } });
    await flush();
    writeCachedRows({
      root: MEMORY_ROOT,
      tasksDir: store.tasksDir,
      tab: "Main",
      tasks: store.tasks,
      lists: [],
      brokenLists: [],
    });
    vault.list = async () => {
      throw new Error("no folder");
    };
    await start({ retriesReads: false });

    expect(sheet()).toBeNull();
    expect(said()).toContain("Callhas text that is not saved.Call Dad");
  });

  it("names the text that failed, and Discard keeps the text typed during the save", async () => {
    const { write } = vault;
    const gate = Promise.withResolvers<void>();
    vault.write = () => gate.promise;
    await press("row Call");
    fireEvent.change(nameField(), { target: { value: "Call Dad" } });
    fireEvent.blur(nameField());
    await flush();
    fireEvent.change(nameField(), { target: { value: "Call Mum" } });
    gate.reject(new Error("disk full"));
    await flush();
    vault.write = write;
    await restart();
    expect(said()).toContain("Call Dadis not saved.");

    await press("discard the unsaved change");
    expect(said()).toContain("Callhas text that is not saved.Call Mum");
    await press("open the unsaved task");
    expect(nameField().value).toBe("Call Mum");
  });

  it("goes by the field that failed, though a note typed later never went", async () => {
    failWrites();
    await rename("Bins", "Bins out");
    await rename("Call", "Call Dad");
    await press("row Call");
    await press(/note/);
    fireEvent.change(screen.getByRole("textbox", { name: "Note" }), {
      target: { value: "Half a thought" },
    });
    await flush();
    expect(keptDrafts().filter(({ failure }) => failure == null)).toHaveLength(1);
    await restart();

    expect(said()).toContain("Call Dad");
    expect(said()).toContain("1 more not saved.");
  });

  it("waits for the first read of the folder", async () => {
    failWrites();
    await rename("Call", "Call Dad");
    const { list } = vault;
    const gate = Promise.withResolvers<void>();
    vault.list = async (...args) => {
      await gate.promise;
      return list(...args);
    };
    await restart();
    expect(said()).toBe("");
    gate.resolve();
    await flush();

    expect(said()).toContain("Call Dad");
    expect(screen.getByRole("button", { name: "open the unsaved task" })).toBeTruthy();
  });
});

describe("a failed save beside the message of a delete", () => {
  it("shows with a message that is already up", async () => {
    const { remove } = vault;
    const held = Promise.withResolvers<void>();
    vault.remove = async (uri) => {
      await held.promise;
      return remove(uri);
    };
    await deleteTask("Milk");
    failWrites();
    await rename("Call", "Call Dad");
    held.resolve();
    await flush(20);
    expect(said()).toContain("Call Dad");
    expect(said()).toContain("Task deleted");

    writeAgain();
    await press("undo delete");
    expect(stored("Milk")).toContain("title: Milk");
  });

  it("stays through the Undo of a later delete", async () => {
    failWrites();
    await rename("Call", "Call Dad");
    await deleteTask("Milk");
    expect(said()).toContain("Task deleted");
    expect(said()).toContain("Call Dad");

    await wait(5_200);
    expect(said()).not.toContain("Task deleted");
    expect(said()).toContain("Call Dad");
  }, 10_000);
});

describe("text that a start hid, while the vault is read", () => {
  const cacheRows = (tasks = store.tasks) =>
    writeCachedRows({
      root: MEMORY_ROOT,
      tasksDir: store.tasksDir,
      tab: "Main",
      tasks,
      lists: [],
      brokenLists: [],
    });
  const holdTheRead = () => {
    const { list } = vault;
    const { promise, resolve } = Promise.withResolvers<void>();
    vault.list = async (folder) => {
      await promise;
      return list(folder);
    };
    return async () => {
      resolve();
      await flush();
    };
  };
  const typeName = async () => {
    await press("row Call");
    fireEvent.change(nameField(), { target: { value: "Call Dad" } });
    await flush();
  };

  it("has no message when its task is about to return with newer text", async () => {
    await typeName();
    hideOpenDrafts();
    const [name] = keptDrafts().filter(isTaskDraft);
    const fields = { ...name.fields, text: "Ask about Sunday" };
    keepDraft({ kind: "task-note", id: nextDraftId(), place: "open", fields });
    cacheRows();
    const finishTheRead = holdTheRead();
    await start();
    expect(sheet()).toBeNull();
    expect(said()).toBe("");

    await finishTheRead();
    expect(nameField().value).toBe("Call Dad");
    expect(screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Note" }).value).toBe(
      "Ask about Sunday",
    );
    expect(said()).toBe("");
  });

  it("waits for the read when last session's rows do not hold its task", async () => {
    await typeName();
    cacheRows(store.tasks.filter(({ name }) => name !== "Call"));
    const finishTheRead = holdTheRead();
    await restart();
    expect(said()).toBe("");

    await finishTheRead();
    expect(said()).toContain("Callhas text that is not saved.Call Dad");
    await press("open the unsaved task");
    expect(nameField().value).toBe("Call Dad");
  });

  it("offers to copy the text when another app deletes the task under the message", async () => {
    await typeName();
    await restart();
    expect(said()).toContain("Callhas text that is not saved.Call Dad");

    await vault.remove(`${MEMORY_ROOT}/Tasks/Call.md`);
    await readAgain();
    await press(/^copy/);
    expect(phone.copied).toEqual(["Call Dad"]);
  });
});

describe("typed text of a task made in the app, after a restart", () => {
  const due = "2099-01-02T09:00";
  const add = async (name: string) => {
    void store.capture({ name, due }, { kind: "main" }).catch(() => undefined);
    await flush();
  };
  const open = async (name: string) => {
    act(() => openRow(store.tasks.find((task) => task.name === name)!.id));
    await flush();
  };
  const made = (name: string) => vault.hooks.read(`Dock/${name}.md`) ?? "";
  const restart = async () => {
    hideOpenDrafts();
    writeCachedRows({
      root: MEMORY_ROOT,
      tasksDir: store.tasksDir,
      tab: "Today",
      tasks: store.tasks.filter((task) => task.data?.due != null),
      lists: [],
      brokenLists: [],
    });
    await start();
  };

  it("opens its own task from the message, not a newer one", async () => {
    await add("Early");
    failWrites();
    await open("Early");
    fireEvent.change(nameField(), { target: { value: "Early typed" } });
    await press("close the task");
    writeAgain();
    await restart();
    await add("Late");


    await press("open the unsaved task");
    expect(nameField().value).toBe("Early typed");
    await press("close the task");
    expect(made("Early typed")).not.toBe("");
    expect(made("Early")).toBe("");
    expect(made("Late")).not.toBe("");
  });

  it("drops only its own text on Discard", async () => {
    await add("Early");
    failWrites();
    await open("Early");
    fireEvent.change(nameField(), { target: { value: "Early typed" } });
    await press("close the task");
    writeAgain();
    await restart();
    await add("Late");
    await open("Late");
    fireEvent.change(nameField(), { target: { value: "Late typed" } });
    const kept = keptDrafts().length;
    await act(async () => void (await store.refresh()));
    await press("close the task");
    await press("discard the unsaved change");


    expect(kept).toBe(2);
    expect(keptDrafts()).toEqual([]);
    expect(made("Late typed")).not.toBe("");
    expect(made("Early")).not.toBe("");
  });

  it("stays out of a newer task when the app died before the file was made", async () => {
    const { create } = vault;
    const died = Promise.withResolvers<never>();
    vault.create = () => died.promise;
    await add("Early");
    await open("Early");
    fireEvent.change(nameField(), { target: { value: "Early typed" } });
    await flush();
    cleanup();
    died.reject(new Error("the app died"));
    await flush();
    await start();
    expect(said()).toContain("Early typed");

    const { promise, resolve } = Promise.withResolvers<void>();
    vault.create = async (...file) => {
      await promise;
      return create.apply(vault, file);
    };
    await add("Late");
    await open("Late");
    const shown = nameField().value;
    resolve();
    await flush();
    await press("close the task");
    expect({ shown, files: Object.keys(vault.hooks.files()).filter((path) => /ate|arly/.test(path)) })
      .toEqual({ shown: "Late", files: ["Dock/Late.md"] });
    expect(said()).toContain("Early typed");
  });
});

describe("text typed while another app renames the file", () => {
  it.each(["a name", "a note"] as const)("closes the sheet and offers %s", async (kind) => {
    await press("row Call");
    if (kind === "a name") {
      fireEvent.change(nameField(), { target: { value: "Call Dad" } });
    } else {
      await press(/note/);
      fireEvent.change(screen.getByRole("textbox", { name: "Note" }), {
        target: { value: "New body." },
      });
    }
    await vault.remove(`${MEMORY_ROOT}/Tasks/Call.md`);
    vault.hooks.write("Tasks/Call elsewhere.md", noteOf("Call"));
    await readAgain();

    const typed = kind === "a name" ? "Call Dad" : "New body.";
    await waitFor(() => expect(sheet()).toBeNull());
    expect(said()).toContain("The app cannot find the task you were editing.");
    expect(said()).toContain(typed);
    await start();
    expect(said()).toContain(typed);
    await press("copy the unsaved text");
    expect(phone.copied).toEqual([typed]);
    expect(stored("Call elsewhere")).toBe(noteOf("Call"));
  });
});

describe("one read in which another app renamed a task and gave its name to a new one", () => {
  const madeOn = (created: string, body: string) =>
    `---\nkind: "[[tasks]]"\ncreated: ${created}\ntitle: Call\n---\n\n${body}\n`;
  const kinds = {
    "made at another time": [madeOn("2026-12-01T10:00", "New one."), noteOf("Call")],
    "made on the same day": [madeOn("2026-10-20T09:00", "New one."), noteOf("Call")],
    "made on the same day, after an edit too": [
      madeOn("2026-10-20T09:00", "New one."),
      madeOn("2026-10-20T09:00", "Edited there."),
    ],
  };
  const swap = async ([taker, moved]: string[]) => {
    vault.hooks.write("Tasks/Call moved.md", moved);
    vault.hooks.write("Tasks/Call.md", taker);
    await readAgain();
  };

  it.each(Object.entries(kinds))("closes the sheet on a note %s", async (_kind, files) => {
    await press("row Call");
    const old = store.tasks.find((task) => task.name === "Call")!;
    await swap(files);

    expect(sheet()).toBeNull();
    const before = vault.hooks.files();
    await act(async () => {
      await Promise.allSettled([store.toggle(old), store.reorder([{ task: old, order: 5000 }])]);
    });
    await flush();
    expect(vault.hooks.files()).toEqual(before);
  });

  it.each(Object.entries(kinds).slice(0, 2))(
    "offers the typed text, and keeps it out of a note %s",
    async (_kind, files) => {
      await press("row Call");
      fireEvent.change(nameField(), { target: { value: "Call Dad" } });
      await swap(files);
      expect(said()).toContain("The app cannot find the task you were editing.Call Dad");

      act(() => openRow(store.tasks.find(({ uri }) => uri.endsWith("Tasks/Call.md"))!.id));
      await flush();
      expect(nameField().value).toBe("Call");
      await press("close the task");
      expect(stored("Call")).toBe(files[0]);
      await start();
      expect(said()).toContain("Call Dad");
    },
  );

  it.each(["closes with it", "failed to save"])(
    "keeps text that %s out of a note that takes the name one read later",
    async (kind) => {
      if (kind === "failed to save") {
        failWrites();
      }
      await press("row Call");
      fireEvent.change(nameField(), { target: { value: "Call Dad" } });
      if (kind === "failed to save") {
        await press("close the task");
        writeAgain();
      }
      const [taker, moved] = kinds["made at another time"];
      await vault.remove(`${MEMORY_ROOT}/Tasks/Call.md`);
      vault.hooks.write("Tasks/Call moved.md", moved);
      await readAgain();
      vault.hooks.write("Tasks/Call.md", taker);
      await readAgain();
      expect(said()).toContain("The app cannot find the task you were editing.Call Dad");

      act(() => openRow(store.tasks.find(({ uri }) => uri.endsWith("Tasks/Call.md"))!.id));
      await flush();
      expect(nameField().value).toBe("Call");
      await press("close the task");
      expect(stored("Call")).toBe(taker);
      expect(said()).toContain("Call Dad");
    },
  );

  it.each(Object.entries(kinds))("keeps the text out of a note %s, after a restart", async (_kind, [taker, moved]) => {
    await press("row Call");
    fireEvent.change(nameField(), { target: { value: "Call Dad" } });
    await flush();
    cleanup();
    vault.hooks.write("Tasks/Call moved.md", moved);
    vault.hooks.write("Tasks/Call.md", taker);
    await start();

    expect(sheet()).toBeNull();
    expect(said()).toContain("The app cannot find the task you were editing.Call Dad");
    expect(stored("Call")).toBe(taker);
  });
});

describe("two tasks made from one template on one day", () => {
  const madeFrom = (own: string) =>
    `---\nkind: "[[tasks]]"\ncreated: 2026-10-20\n---\n\n- [ ] gather\n- [ ] send\n\n${own}\n`;
  const [call, bins] = [madeFrom("Ring Mum."), madeFrom("Green one.")];
  const ticked = call.replaceAll("[ ]", "[x]");
  const moves = {
    "the other one takes the name of the open one": { Call: bins },
    "the other one swaps names with the open one": { Call: bins, Bins: call },
    "a new one takes the name, and the open one left with its boxes ticked": {
      Call: madeFrom("Oat."),
      Bins: bins,
      "Call Mum": ticked,
    },
    "a new one takes the name, and the open one left with a step changed": {
      Call: madeFrom("Oat."),
      Bins: bins,
      "Call Mum": ticked.replace("send", "send by post"),
    },
  };
  const presses = {
    tick: () => press("mark done"),
    delete: deleteOpenTask,
    "typed name": async () => {
      fireEvent.change(nameField(), { target: { value: "Call Dad" } });
      fireEvent.blur(nameField());
    },
  };
  const move = async (files: Record<string, string>) => {
    await vault.remove(`${MEMORY_ROOT}/Tasks/Bins.md`);
    Object.entries(files).forEach(([name, text]) => vault.hooks.write(`Tasks/${name}.md`, text));
  };

  beforeEach(async () => {
    vault.hooks.write("Tasks/Call.md", call);
    vault.hooks.write("Tasks/Bins.md", bins);
    await start();
    await press("row Call");
  });

  describe.each(Object.entries(moves))("when %s", (_how, after) => {
    it("closes the sheet", async () => {
      await move(after);
      await readAgain();

      expect(sheet()).toBeNull();
    });

    it.each(Object.entries(presses))("keeps a %s out of it", async (_what, act) => {
      await move(after);
      const files = vault.hooks.files();
      await act();
      await flush(20);

      expect(vault.hooks.files()).toEqual(files);
      expect(sheet()).toBeNull();
    });

    it("keeps typed text out of it after a restart", async () => {
      fireEvent.change(nameField(), { target: { value: "Call Dad" } });
      await flush();
      cleanup();
      await move(after);
      await start();

      expect(sheet()).toBeNull();
      expect(said()).toContain("Call Dad");
    });
  });

  it("keeps an edited one open after a restart, beside a copy that the sheet had seen", async () => {
    fireEvent.change(nameField(), { target: { value: "Call D" } });
    vault.hooks.write("Tasks/Call copy.md", call);
    await readAgain();
    fireEvent.change(nameField(), { target: { value: "Call Dad" } });
    await flush();
    cleanup();
    vault.hooks.write("Tasks/Call.md", `${call}Added there.\n`);
    await start();

    expect(nameField().value).toBe("Call Dad");
    expect(said()).toBe("");
  });

  it("keeps an edited one open after a restart, beside the other", async () => {
    fireEvent.change(nameField(), { target: { value: "Call Dad" } });
    await flush();
    cleanup();
    vault.hooks.write("Tasks/Call.md", call.replace("Ring Mum.", "Ring Gran."));
    await start();

    expect(nameField().value).toBe("Call Dad");
    expect(said()).toBe("");
  });

  it("keeps an edited one open after a restart, when the app renamed its file under the typing", async () => {
    fireEvent.change(nameField(), { target: { value: "Call Dad" } });
    fireEvent.blur(nameField());
    fireEvent.change(nameField(), { target: { value: "Call Dad now" } });
    await flush(20);
    cleanup();
    vault.hooks.write("Tasks/Call Dad.md", stored("Call Dad").replace("Ring Mum.", "Ring Gran."));
    await start();

    expect(nameField().value).toBe("Call Dad now");
    expect(said()).toBe("");
  });
});

it("waits for a read of the folder before it judges whose text a draft holds", async () => {
  const newer = noteOf("Call").replace("2026-10-20T09:00", "2026-12-01T10:00");
  const cached = { root: MEMORY_ROOT, tasksDir: store.tasksDir, tab: "Main", lists: [], brokenLists: [] };
  const lastShown = store.tasks;
  vault.hooks.write("Tasks/Call.md", newer);
  await start();
  await press("row Call");
  fireEvent.change(nameField(), { target: { value: "Call Dad" } });
  await flush();
  cleanup();
  writeCachedRows({ ...cached, tasks: lastShown });
  await start();

  expect(nameField().value).toBe("Call Dad");
  expect(said()).toBe("");
});

it("ticks an unchanged task without a look at the folder", async () => {
  await press("row Call");
  const list = vi.spyOn(vault, "list");
  await press("mark done");
  await flush(20);

  expect(stored("Call")).toContain("completed: ");
  expect(list).not.toHaveBeenCalled();
});

describe("an edit from another device under an open sheet", () => {
  const day = (title: string, body: string) =>
    `---\nkind: "[[tasks]]"\ncreated: 2026-10-20\ntitle: ${title}\n---\n\n${body}\n`;
  const newcomers = {
    "no newcomer": 0,
    "a newcomer made on the same day": 1,
    "a first sync of 400 tasks made on the same day": 400,
  };

  it.each(["due: 2026-1", "status: waiting"])("keeps it and its text open when the edit leaves %s", async (bad) => {
    await press("row Call");
    fireEvent.change(nameField(), { target: { value: "Call Dad" } });
    const broken = noteOf("Call").replace("title: Call", `title: Call\n${bad}`);
    vault.hooks.write("Tasks/Call.md", broken);
    await readAgain();

    expect(nameField().value).toBe("Call Dad");
    expect(said()).toBe("");
    fireEvent.blur(nameField());
    await flush(20);
    expect(stored("Call")).toBe(broken);

    vault.hooks.write("Tasks/Call.md", noteOf("Call"));
    await readAgain();
    await press("retry save");
    expect(stored("Call")).toContain("title: Call Dad");
  });

  it("keeps a checklist and its text open when every box gets ticked", async () => {
    const steps = `---\nkind: "[[tasks]]"\ncreated: 2026-10-20\n---\n\n- [ ] gather\n- [ ] send\n`;
    vault.hooks.write("Tasks/Call.md", steps);
    await start();
    await press("row Call");
    fireEvent.change(nameField(), { target: { value: "Call Dad" } });
    vault.hooks.write("Tasks/Call.md", steps.replaceAll("[ ]", "[x]"));
    await readAgain();

    expect(nameField().value).toBe("Call Dad");
    expect(said()).toBe("");
  });

  it("lets the sheet delete the task", async () => {
    await press("row Call");
    vault.hooks.write("Tasks/Call.md", `${noteOf("Call")}Added there.\n`);
    await deleteOpenTask();
    await flush(20);

    expect(stored("Call")).toBe("");
    expect(said()).toContain("Task deleted");
  });

  it("closes it and offers the text when a newcomer could be the same task", async () => {
    const bare = (due: string) => `---\nkind: "[[tasks]]"\ncreated: 2026-10-20\ndue: ${due}\n---\n`;
    vault.hooks.write("Tasks/Call.md", bare("2099-01-02"));
    await start();
    await press("row Call");
    fireEvent.change(nameField(), { target: { value: "Call Dad" } });
    vault.hooks.write("Tasks/Call.md", bare("2099-01-03"));
    vault.hooks.write("Tasks/Added.md", bare("2099-01-02"));
    await readAgain();

    expect(sheet()).toBeNull();
    expect(said()).toContain("Call Dad");
  });

  it.each(Object.entries(newcomers))("keeps it and its text open with %s", async (_kind, count) => {
    vault.hooks.write("Tasks/Call.md", day("Call", "Body."));
    await start();
    await press("row Call");
    fireEvent.change(nameField(), { target: { value: "Call Dad" } });
    vault.hooks.write("Tasks/Call.md", day("Call", "Edited there."));
    for (let n = 0; n < count; n += 1) {
      vault.hooks.write(`Tasks/Added ${n}.md`, day(`Added ${n}`, `Added there ${n}.`));
    }
    await readAgain();

    expect(nameField().value).toBe("Call Dad");
    await press("close the task");
    expect(said()).toBe("");
    expect(stored("Call")).toContain("title: Call Dad");
    expect(stored("Call")).toContain("Edited there.");
  });
});

describe("a failed save of a task that is gone", () => {
  const goes = async () => {
    failWrites();
    await press("row Call");
  };
  const leaves = async () => {
    await press("close the task");
    await vault.remove(`${MEMORY_ROOT}/Tasks/Call.md`);
    await readAgain();
  };

  it("says so for a due date, which no file holds", async () => {
    await goes();
    await edits["a due date"].make();
    await leaves();
    expect(said()).toContain("The app cannot find this task.");
    expect(screen.queryByRole("button", { name: "open the unsaved task" })).toBeNull();

    await press("discard the unsaved change");
    expect(toast()).toBeNull();
  });

  it("offers Copy text for typed text", async () => {
    await goes();
    await edits["a name"].make();
    await leaves();
    await press("copy the unsaved text");

    expect(phone.copied).toEqual(["Call Dad"]);
    expect(toast()).toBeNull();
  });

  it("still tells of a due date once the user has copied the text", async () => {
    await goes();
    await edits["a due date"].make();
    await edits["a name"].make();
    await leaves();
    await press("copy the unsaved text");

    expect(phone.copied).toEqual(["Call Dad"]);
    expect(said()).toContain("is not saved. The app cannot find this task.");
  });

  it("waits while another vault folder is open", async () => {
    await goes();
    await edits["a due date"].make();
    await press("close the task");
    const first = vault.savedRoot;
    const other = `${MEMORY_ROOT}/Other`;
    vault.requestRoot = async () => other;
    vault.savedRoot = async () => other;
    await press("choose a folder");
    expect(screen.getByRole("status", { name: "tasks" }).textContent).toBe("Else");
    expect(toast()).toBeNull();

    vault.requestRoot = async () => MEMORY_ROOT;
    vault.savedRoot = first;
    await press("choose a folder");
    expect(said()).toContain("Call");
  });
});

const banner = () => within(sheet()!).getByRole("alert").textContent ?? "";
const asksForBoth = () => {
  expect(banner()).toContain("Mine: Call Dad");
  expect(banner()).toContain("Theirs: Call Gran");
  expect(stored("Call")).toContain("title: Call Gran");
};
const clash = async () => {
  await press("row Call");
  vault.hooks.write("Tasks/Call.md", noteOf("Call Gran"));
  fireEvent.change(nameField(), { target: { value: "Call Dad" } });
  fireEvent.blur(nameField());
  await flush();
  asksForBoth();
};

describe.each(["renamed", "deleted"])("a new note with the name of an open task that another device %s", (way) => {
  const taker = noteOf("Call").replace("2026-10-20T09:00", "2026-12-01T10:00").replace("Body.", "New one.");
  let left: string | null;
  const take = () => {
    left = way === "renamed" ? stored("Call") : null;
    if (left != null) {
      vault.hooks.write("Tasks/Call moved.md", left);
    }
    vault.hooks.write("Tasks/Call.md", taker);
  };
  const type = async () => {
    await press("row Call");
    fireEvent.change(nameField(), { target: { value: "Call Dad" } });
    await flush();
  };
  const save = async () => {
    fireEvent.blur(nameField());
    await flush(20);
  };
  const takeAfter = (op: "read" | "create") => {
    const call = vault[op] as (...args: unknown[]) => Promise<unknown>;
    (vault as Record<typeof op, unknown>)[op] = async (...args: unknown[]) => {
      const done = await call.apply(vault, args);
      (vault as Record<typeof op, unknown>)[op] = call;
      take();
      return done;
    };
  };
  const expectBothNotesWhole = () => {
    expect(stored("Call")).toBe(taker);
    expect(vault.hooks.read("Tasks/Call moved.md")).toBe(left);
  };

  const moments: Record<string, () => Promise<void>> = {
    "comes with a read": async () => {
      await type();
      take();
      await readAgain();
    },
    "is there when the save starts": async () => {
      await type();
      take();
      await save();
    },
    "lands while the save runs": async () => {
      await type();
      takeAfter("read");
      await save();
    },
    "comes with a read while both values show": async () => {
      await clash();
      take();
      await readAgain();
    },
    "is there when the user presses Keep mine": async () => {
      await clash();
      take();
      await press(/^keep mine/);
    },
    "is there when the user presses Use theirs": async () => {
      await clash();
      take();
      await press(/^use theirs/);
    },
    "is there when the app starts again": async () => {
      await type();
      cleanup();
      take();
      await start();
    },
    "is there when the user ticks the task": async () => {
      await type();
      take();
      await press("mark done");
    },
    "is there when the user deletes the task": async () => {
      await type();
      take();
      await deleteOpenTask();
    },
  };

  it.each(Object.entries(moments))("stays as it was when it %s, and the typed text is offered", async (_when, play) => {
    await play();
    await flush(20);

    expectBothNotesWhole();
    expect(sheet()).toBeNull();
    expect(said()).toContain("The app cannot find the task you were editing.Call Dad");

    await restart();
    expect(said()).toContain("Call Dad");
    act(() => openRow(store.tasks.find(({ uri }) => uri.endsWith("Tasks/Call.md"))!.id));
    await flush();
    expect(nameField().value).toBe("Call");
    await press("close the task");
    expectBothNotesWhole();
  });

  it("stays when it lands while the app renames the file", async () => {
    const plain = noteOf("Call").replace("title: Call\n", "");
    vault.hooks.write("Tasks/Call.md", plain);
    await start();
    await type();
    takeAfter("create");
    await save();

    expectBothNotesWhole();
    expect(sheet()).toBeNull();
    expect(vault.hooks.read("Tasks/Call Dad.md")).toBeNull();
    expect(said()).toContain("Call Dad");
  });

  it.each(["a due date", "a list"] as const)("gets no change to %s, and the app says it is not saved", async (kind) => {
    await press("row Call");
    take();
    await edits[kind].make();
    await flush(20);

    expectBothNotesWhole();
    expect(sheet()).toBeNull();
    expect(said()).toContain("Callis not saved. The app cannot find this task.");
  });

  it("gets neither a due date nor a name that wait together, and the app tells of both", async () => {
    failWrites();
    await press("row Call");
    await edits["a due date"].make();
    fireEvent.change(nameField(), { target: { value: "Call Dad" } });
    await flush();
    writeAgain();
    take();
    await readAgain();
    expect(said()).toContain("1 more not saved.");

    await press("copy the unsaved text");
    expect(phone.copied).toEqual(["Call Dad"]);
    expect(said()).toContain("is not saved. The app cannot find this task.");
    expectBothNotesWhole();
  });

  it.each(["mark done", "delete"])("stays when the user presses %s with nothing typed", async (button) => {
    await press("row Call");
    take();
    await (button === "delete" ? deleteOpenTask() : press(button));
    await flush(20);

    expectBothNotesWhole();
    expect(sheet()).toBeNull();
    expect(store.tasks.map(({ uri, text }) => [uri.slice(`${MEMORY_ROOT}/`.length), text])).toContainEqual([
      "Tasks/Call.md",
      taker,
    ]);
  });
});

it("keeps the sheet open when the user rewrites every line of a task that names only its day", async () => {
  vault.hooks.write(
    "Tasks/Call.md",
    '---\nkind: "[[tasks]]"\ncreated: 2026-10-20\n---\n\nRing Mum.\nAsk about Sunday.\n',
  );
  await start();
  await press("row Call");
  await edits["a note"].make();
  await flush(20);
  await readAgain();

  expect(stored("Call")).toContain("New body.");
  expect(stored("Call")).not.toContain("Ring Mum.");
  edits["a note"].shows();
  expect(said()).toBe("");
});

describe("a save that finds the name from another device", () => {
  const nothingWaits = async () => {
    await press("close the task");
    await waitFor(() => expect(sheet()).toBeNull());
    expect(toast()).toBeNull();
    expect(keptDrafts()).toEqual([]);
  };

  it("shows both again from the message, and an answer ends the message", async () => {
    await clash();
    await press("close the task");
    expect(said()).toContain("Call Dadis not saved.");
    await press("open the unsaved task");
    asksForBoth();

    await press(/^keep mine/);
    expect(stored("Call")).toContain("title: Call Dad");
    await nothingWaits();
  });

  it("tells of it after a restart, and asks again before it writes", async () => {
    await clash();
    await restart();
    expect(said()).toContain("Call Dadis not saved.");
    await press("open the unsaved task");
    expect(nameField().value).toBe("Call Dad");
    fireEvent.blur(nameField());
    await flush();
    asksForBoth();

    await press(/^use theirs/);
    expect(stored("Call")).toContain("title: Call Gran");
    await nothingWaits();
  });

  it("keeps a name typed while Use theirs saves, and does not say that it failed", async () => {
    await clash();
    await edits["a list"].make();
    const { write } = vault;
    const gate = Promise.withResolvers<void>();
    vault.write = async (uri, text) => {
      await gate.promise;
      return write(uri, text);
    };
    await press(/^use theirs/);
    fireEvent.change(nameField(), { target: { value: "Call Mum" } });
    gate.resolve();
    await flush();
    expect(stored("Call")).toContain("title: Call Gran");
    await restart();
    expect(said()).toContain("Call Granhas text that is not saved.Call Mum");

    await press("row Call");
    expect(nameField().value).toBe("Call Mum");
    fireEvent.blur(nameField());
    await flush();
    expect(stored("Call")).toContain("title: Call Mum");
    expect(stored("Call")).toContain(edits["a list"].lands);
    await nothingWaits();
  });

  it("keeps their name when Use theirs fails and Retry comes from the message", async () => {
    await clash();
    await edits["a list"].make();
    failWrites();
    await press(/^use theirs/);
    await press("close the task");
    expect(said()).toContain("is not saved.");

    writeAgain();
    await press("open the unsaved task");
    await press("retry save");
    expect(stored("Call")).toContain("title: Call Gran");
    expect(stored("Call")).toContain(edits["a list"].lands);
    await nothingWaits();
  });
});

describe("random stories of a phone with a sheet open and another device", () => {
  type Tap =
    | "type"
    | "pick a date"
    | "leave the field"
    | "close"
    | "tick"
    | "delete"
    | "keep mine"
    | "use theirs"
    | "open the message"
    | "read"
    | "restart";
  type Swap = {
    do: "take the name";
    way: "renamed" | "deleted";
    during: "now" | "read" | "create";
    sameDay: boolean;
  };
  type Step = { do: Tap } | { do: "open" | "edit there" | "remove there"; at: number } | Swap;

  const at = fc.nat({ max: 5 });
  const steps = (...names: Tap[]) => fc.constantFrom(...names).map((name): Step => ({ do: name }));
  const step: fc.Arbitrary<Step> = fc.oneof(
    { weight: 4, arbitrary: fc.record({ do: fc.constant("open" as const), at }) },
    { weight: 7, arbitrary: steps("type", "type", "pick a date", "leave the field", "leave the field") },
    { weight: 4, arbitrary: steps("close", "tick", "delete") },
    { weight: 3, arbitrary: steps("keep mine", "use theirs", "open the message") },
    { weight: 4, arbitrary: steps("read", "read", "restart") },
    { weight: 2, arbitrary: fc.record({ do: fc.constantFrom("edit there" as const, "remove there" as const), at }) },
    {
      weight: 6,
      arbitrary: fc.record({
        do: fc.constant("take the name" as const),
        way: fc.constantFrom("renamed" as const, "deleted" as const),
        during: fc.constantFrom("now" as const, "read" as const, "create" as const),
        sameDay: fc.boolean(),
      }),
    },
  );
  const opens = at.map((row): Step => ({ do: "open", at: row }));
  const rest = fc.array(step, { minLength: 4, maxLength: 14 });
  const story = fc.tuple(
    fc.boolean(),
    fc.tuple(opens, rest).map(([first, later]) => [first, ...later]),
  );

  const noteNumber = (text: string | null | undefined) => /Note (\d+)\./.exec(text ?? "")?.[1] ?? null;
  const pathOf = (uri: string) => uri.slice(`${MEMORY_ROOT}/`.length);
  const textIn = (uri: string) => vault.hooks.read(pathOf(uri));
  const button = (name: string | RegExp) => screen.queryByRole("button", { name });

  async function play([isTitled, all]: [boolean, Step[]]): Promise<{ wrote: string[]; lost: string[] }> {
    let notes = 0;
    let texts = 0;
    let opened: { note: string; uri: string } | null = null;
    const wrote: string[] = [];
    const lost: string[] = [];
    const typed = new Map<string, string>();
    const newNote = (name: string, created: string) => {
      notes += 1;
      const title = isTitled ? `title: ${name}\n` : "";
      return `---\nkind: "[[tasks]]"\ncreated: ${created}\n${title}---\n\nNote ${notes}.\nLine of ${notes}.\n`;
    };
    const day = "2026-10-20";
    sharedFakeAppFiles.reset();
    cleanup();
    vault = createMemoryVault(
      Object.fromEntries(["Call", "Bins", "Milk"].map((name) => [`Tasks/${name}.md`, newNote(name, day)])),
    );
    const { write, remove } = vault;
    const check = (uri: string) => {
      const there = noteNumber(textIn(uri));
      if (there != null && opened != null && there !== opened.note) {
        wrote.push(`${pathOf(uri)}: note ${there}, not ${opened.note}`);
      }
    };
    vault.write = async (uri, text) => {
      check(uri);
      return write(uri, text);
    };
    vault.remove = async (uri) => {
      check(uri);
      return remove(uri);
    };
    const take = ({ way, sameDay }: Swap) => {
      const { uri } = opened!;
      const old = textIn(uri);
      if (old == null) {
        return;
      }
      const created = sameDay ? day : `2026-11-${10 + notes}`;
      const taker = newNote(pathOf(uri).slice("Tasks/".length, -".md".length), created);
      if (way === "renamed") {
        vault.hooks.write(`Tasks/Moved ${notes}.md`, old);
      }
      vault.hooks.write(pathOf(uri), taker);
    };
    const dropText = () => {
      const { note } = opened!;
      [...typed].filter(([, from]) => from === note).forEach(([text]) => typed.delete(text));
    };
    const lookForText = () => {
      const files = Object.entries(vault.hooks.files());
      for (const [text, note] of typed) {
        if (files.some(([path, body]) => path.includes(text) || body.includes(text))) {
          typed.delete(text);
        } else if (!keptDrafts().some(({ fields }) => "text" in fields && fields.text === text)) {
          lost.push(`"${text}" of note ${note}`);
          typed.delete(text);
        }
      }
    };

    await start();
    for (const each of all) {
      const isOpen = sheet() != null;
      if (each.do === "open" && !isOpen && store.tasks.length > 0) {
        const task = store.tasks[each.at % store.tasks.length];
        opened = { note: noteNumber(task.text)!, uri: task.uri };
        act(() => openRow(task.id));
        await flush();
      } else if (each.do === "type" && isOpen) {
        dropText();
        texts += 1;
        typed.set(`Typed ${texts}`, opened!.note);
        fireEvent.change(nameField(), { target: { value: `Typed ${texts}` } });
      } else if (each.do === "pick a date" && isOpen && button("add due date") != null) {
        await press("add due date");
        if (button("Tomorrow") != null) {
          await press("Tomorrow");
        }
      } else if (each.do === "leave the field" && isOpen) {
        fireEvent.blur(nameField());
      } else if (each.do === "close" && isOpen) {
        await press("close the task");
      } else if (each.do === "tick" && button("mark done") != null) {
        await press("mark done");
      } else if (each.do === "delete" && isOpen) {
        const before = opened!.note;
        await deleteOpenTask();
        await flush(20);
        if (!Object.values(vault.hooks.files()).some((text) => noteNumber(text) === before)) {
          dropText();
        }
      } else if (each.do === "keep mine" && button(/^keep mine/) != null) {
        await press(/^keep mine/);
      } else if (each.do === "use theirs" && button(/^use theirs/) != null) {
        dropText();
        await press(/^use theirs/);
      } else if (each.do === "open the message" && button("open the unsaved task") != null) {
        await press("open the unsaved task");
        const note = typed.get(nameField().value);
        const row = store.tasks.find(({ text }) => noteNumber(text) === note);
        opened = note == null ? opened : { note, uri: row?.uri ?? opened!.uri };
      } else if (each.do === "read") {
        await readAgain();
      } else if (each.do === "restart") {
        await start();
      } else if (each.do === "edit there" || each.do === "remove there") {
        const paths = Object.keys(vault.hooks.files());
        const path = paths[each.at % paths.length];
        if (path != null && each.do === "remove there") {
          await remove(`${MEMORY_ROOT}/${path}`);
        } else if (path != null) {
          vault.hooks.write(path, `${vault.hooks.read(path)}Added there.\n`);
        }
      } else if (each.do === "take the name" && opened != null) {
        if (each.during === "now") {
          take(each);
        } else {
          const call = vault[each.during] as (...args: unknown[]) => Promise<unknown>;
          const takeAfter = async (...args: unknown[]) => {
            const done = await call.apply(vault, args);
            if (each.during === "create" || args[0] === opened!.uri) {
              Object.assign(vault, { [each.during]: call });
              take(each);
            }
            return done;
          };
          Object.assign(vault, { [each.during]: takeAfter });
        }
      }
      await flush(20);
      if (opened != null) {
        const file = Object.entries(vault.hooks.files()).find(([, text]) => noteNumber(text) === opened!.note);
        opened = file == null ? opened : { ...opened, uri: `${MEMORY_ROOT}/${file[0]}` };
      }
      lookForText();
    }
    cleanup();
    return { wrote, lost };
  }

  const numRuns = Number(process.env.STORY_RUNS ?? 25);

  it("write only to the note that the sheet opened, and keep every typed text", async () => {
    const bad = { wrote: [] as string[], lost: [] as string[] };
    for (const each of await fc.sample(story, { seed: 20270102, numRuns })) {
      const { wrote, lost } = await play(each);
      const told = `${JSON.stringify(each)} ${[...wrote, ...lost].join(", ")}`;
      if (wrote.length > 0) {
        bad.wrote.push(told);
      }
      if (lost.length > 0) {
        bad.lost.push(told);
      }
    }
    expect(
      { stories: numRuns, wroteElsewhere: bad.wrote.length, lostText: bad.lost.length },
      [...bad.wrote, ...bad.lost].slice(0, 3).join("\n"),
    ).toEqual({ stories: numRuns, wroteElsewhere: 0, lostText: 0 });
  }, numRuns * 4_000);
});
