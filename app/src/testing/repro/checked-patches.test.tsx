/* eslint-disable react-hooks/globals */
// The Probe pattern: the test reads the provider's hooks through module
// bindings, which is the shape the rule forbids in app code.

// The ticket's row counts, driven through the store a screen uses. A
// tick that finds the next note it already made leaves one row for it,
// and a tap queued on the pending row lands on the survivor.

import * as React from "react";
import {
  QueryClientProvider,
  type QueryClient,
} from "@tanstack/react-query";
import { act, render, type RenderResult } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { VaultWriter } from "@/lib/vault/adapter";
import {
  MEMORY_ROOT,
  createMemoryVault,
  type MemoryVault,
  type VaultOp,
} from "@/lib/vault/adapters/memory";
import { VaultProvider } from "@/lib/vault/vault-provider";
import { makeQueryClient } from "@/lib/react-query";
import { TasksProvider } from "@/stores/tasks/tasks-provider";
import { useStoreSnapshot, type StoreSnapshot } from "@/testing/store-snapshot";
import { sharedFakeAppFiles } from "@/testing/fake-app-files";
import type { TaskItem } from "@/types/task";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const TASKS = `${MEMORY_ROOT}/Tasks`;
const WATER = `${TASKS}/Water.md`;
const NEXT = `${TASKS}/Water 2026-10-27.md`;

const WATER_TEXT =
  '---\nkind: "[[tasks]]"\ncreated: 2026-10-20\ntitle: Water\ndue: 2026-10-20\nrecurrence: FREQ=WEEKLY\n---\n\nBody.\n';
const NEXT_TEXT =
  '---\nkind: "[[tasks]]"\ncreated: 2026-10-26\ntitle: Water\ndue: 2026-10-27\nrecurrence: FREQ=WEEKLY\nreminders:\n  - 2026-10-27T09:00\nrecurrence previous: "[[Water]]"\n---\n\nBody.\n';
const ARTIST = `${MEMORY_ROOT}/Dock/Study an artist.md`;
const ARTIST_TEXT =
  '---\nkind: "[[series]]"\ncreated: 2026-10-20\ntitle: Study an artist\nmakes: "[[tasks]]"\n---\n\nBody.\n';

let vault: MemoryVault;
let client: QueryClient | null = null;
let latest: StoreSnapshot | null = null;
let view: RenderResult | null = null;
/** Writes to hold before they land. */
let holdWrites = 0;
const held: (() => void)[] = [];
/** Fail the next call of this op on this file name. */
const failures: { op: VaultOp; name: string }[] = [];
/** An outside edit to make after a file's nth read. */
let edits: { path: string; read: number; line: string }[] = [];
const reads = new Map<string, number>();

vi.mock("react-native", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-native")>()),
  Platform: { OS: "android" },
  AppState: {
    addEventListener: () => ({ remove: () => undefined }),
  },
}));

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

function pathOf(uri: string): string {
  return uri.slice(MEMORY_ROOT.length + 1);
}

async function hold(): Promise<void> {
  if (holdWrites === 0) {
    return;
  }
  holdWrites -= 1;
  const gate = Promise.withResolvers<void>();
  held.push(gate.resolve);
  await gate.promise;
}

/** The vault the store sees: outside edits, held writes and failures. */
function instrumented(inner: MemoryVault): VaultWriter {
  return {
    ...inner,
    async read(uri) {
      const text = await inner.read(uri);
      const path = pathOf(uri);
      const count = (reads.get(path) ?? 0) + 1;
      reads.set(path, count);
      const at = edits.findIndex(
        (edit) => edit.path === path && edit.read === count,
      );
      if (at !== -1) {
        const [edit] = edits.splice(at, 1);
        inner.hooks.write(path, `${text}${edit.line}`);
      }
      return text;
    },
    async write(uri, text) {
      const failure = failures.findIndex(
        (entry) => entry.op === "write" && entry.name === nameOf(uri),
      );
      if (failure !== -1) {
        failures.splice(failure, 1);
        throw new Error(`write failed: ${nameOf(uri)}`);
      }
      await hold();
      return inner.write(uri, text);
    },
    async create(folderUri, fileName, text) {
      const failure = failures.findIndex(
        (entry) => entry.op === "create" && entry.name === fileName,
      );
      if (failure !== -1) {
        failures.splice(failure, 1);
        throw new Error(`create failed: ${fileName}`);
      }
      return inner.create(folderUri, fileName, text);
    },
    async remove(uri) {
      const failure = failures.findIndex(
        (entry) => entry.op === "remove" && entry.name === nameOf(uri),
      );
      if (failure !== -1) {
        failures.splice(failure, 1);
        throw new Error(`remove failed: ${nameOf(uri)}`);
      }
      return inner.remove(uri);
    },
  };
}

function nameOf(uri: string): string {
  return uri.slice(uri.lastIndexOf("/") + 1);
}

function Probe() {
  latest = useStoreSnapshot();
  return null;
}

function store(): StoreSnapshot {
  if (latest == null) {
    throw new Error("the store has not rendered");
  }
  return latest;
}

function taskRow(uri: string): TaskItem {
  const found = store().tasks.find((task) => task.uri === uri);
  if (found == null) {
    throw new Error(`${nameOf(uri)} is not in the store`);
  }
  return found;
}

function rowsAt(uri: string): TaskItem[] {
  return store().tasks.filter((task) => task.uri === uri);
}

function pendingRow(): TaskItem {
  const found = store().tasks.find((task) => task.id.startsWith("pending://"));
  if (found == null) {
    throw new Error("no pending row is up");
  }
  return found;
}

async function flush(turns = 6): Promise<void> {
  await act(async () => {
    for (let turn = 0; turn < turns; turn += 1) {
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
    }
  });
}

async function mount(): Promise<void> {
  client = makeQueryClient();
  const defaults = client.getDefaultOptions();
  client.setDefaultOptions({
    ...defaults,
    queries: { ...defaults.queries, retry: false },
  });
  const owned = client;
  await act(async () => {
    view = render(
      <QueryClientProvider client={owned}>
        <VaultProvider adapter={instrumented(vault)}>
          <TasksProvider>
            <Probe />
          </TasksProvider>
        </VaultProvider>
      </QueryClientProvider>,
    );
  });
  await flush();
}

/** A fresh app start over the same vault: rows come from disk alone. */
async function restart(): Promise<void> {
  await act(async () => {
    view?.unmount();
  });
  view = null;
  latest = null;
  client = null;
  reads.clear();
  await mount();
}

async function release(): Promise<void> {
  await act(async () => {
    held.shift()?.();
  });
  await flush();
}

/** Edit this file after its next `after` reads from now. */
function outsideEdit(path: string, after: number, line: string): void {
  const read = (reads.get(path) ?? 0) + after;
  edits = edits.filter((edit) => edit.path !== path);
  edits.push({ path, read, line });
}

beforeEach(() => {
  vault = createMemoryVault();
  holdWrites = 0;
  held.length = 0;
  failures.length = 0;
  edits = [];
  reads.clear();
  latest = null;
  client = null;
  view = null;
  sharedFakeAppFiles.reset();
});

afterEach(async () => {
  await act(async () => {
    held.splice(0).forEach((resolve) => resolve());
  });
  await flush();
  await act(async () => {
    view?.unmount();
  });
  view = null;
});

describe("a tick that finds its next note", () => {
  it("leaves one next note and one row after a restart", async () => {
    vault.hooks.write("Tasks/Water.md", WATER_TEXT);
    await mount();
    await act(async () => {
      await store().toggle(taskRow(WATER));
    });
    await flush(8);
    expect(Object.keys(vault.hooks.files())).toContain("Tasks/Water 2026-10-27.md");

    // The app dies before the completion. On restart the folder holds
    // the open task and its next note, so the rows come from disk.
    vault.hooks.write("Tasks/Water.md", WATER_TEXT);
    await restart();
    expect(rowsAt(NEXT)).toHaveLength(1);

    await act(async () => {
      await store().toggle(taskRow(WATER));
    });
    await flush(8);

    expect(store().failures).toEqual([]);
    expect(rowsAt(NEXT)).toHaveLength(1);
    expect(
      Object.keys(vault.hooks.files()).filter((path) =>
        path.startsWith("Tasks/Water "),
      ),
    ).toEqual(["Tasks/Water 2026-10-27.md"]);
    expect(vault.hooks.read("Tasks/Water.md")).toContain("completed:");
  });

  it("leaves one next note and one row after a retry", async () => {
    vault.hooks.write("Tasks/Water.md", WATER_TEXT);
    await mount();
    // The completion fails and the next note cannot be taken back.
    failures.push({ op: "write", name: "Water.md" });
    failures.push({ op: "remove", name: "Water 2026-10-27.md" });
    await act(async () => {
      await store().toggle(taskRow(WATER));
    });
    await flush(8);
    expect(store().failures).toHaveLength(1);
    expect(rowsAt(NEXT)).toHaveLength(1);

    const [failure] = store().failures;
    if (failure.kind !== "failure") {
      throw new Error("the tick did not fail");
    }
    failure.retry();
    await flush(10);

    expect(rowsAt(NEXT)).toHaveLength(1);
    expect(
      Object.keys(vault.hooks.files()).filter((path) =>
        path.startsWith("Tasks/Water "),
      ),
    ).toEqual(["Tasks/Water 2026-10-27.md"]);
    expect(vault.hooks.read("Tasks/Water.md")).toContain("completed:");
  });

  it("leaves one next note and one row after a fresh tap", async () => {
    vault.hooks.write("Tasks/Water.md", WATER_TEXT);
    await mount();
    failures.push({ op: "write", name: "Water.md" });
    failures.push({ op: "remove", name: "Water 2026-10-27.md" });
    await act(async () => {
      await store().toggle(taskRow(WATER));
    });
    await flush(8);
    expect(rowsAt(NEXT)).toHaveLength(1);

    await act(async () => {
      await store().toggle(taskRow(WATER));
    });
    await flush(10);

    expect(rowsAt(NEXT)).toHaveLength(1);
    expect(
      Object.keys(vault.hooks.files()).filter((path) =>
        path.startsWith("Tasks/Water "),
      ),
    ).toEqual(["Tasks/Water 2026-10-27.md"]);
    expect(vault.hooks.read("Tasks/Water.md")).toContain("completed:");
  });

  it("keeps one next note and one row after an untick that kept it", async () => {
    vault.hooks.write("Tasks/Water.md", WATER_TEXT);
    await mount();
    await act(async () => {
      await store().toggle(taskRow(WATER));
    });
    await flush(8);
    // Another app edits the next note, so the untick has to keep it.
    vault.hooks.write(
      "Tasks/Water 2026-10-27.md",
      `${NEXT_TEXT}An edit.\n`,
    );

    await act(async () => {
      await store().toggle(taskRow(WATER));
    });
    await flush(8);
    expect(store().failures.filter((entry) => entry.kind === "failure")).toEqual(
      [],
    );
    expect(vault.hooks.read("Tasks/Water 2026-10-27.md")).toContain("An edit.");

    await act(async () => {
      await store().toggle(taskRow(WATER));
    });
    await flush(8);

    expect(rowsAt(NEXT)).toHaveLength(1);
    expect(
      Object.keys(vault.hooks.files()).filter((path) =>
        path.startsWith("Tasks/Water "),
      ),
    ).toEqual(["Tasks/Water 2026-10-27.md"]);
    expect(vault.hooks.read("Tasks/Water.md")).toContain("completed:");
  });

  it("lands a tap queued on the pending row on the surviving row", async () => {
    vault.hooks.write("Tasks/Water.md", WATER_TEXT);
    vault.hooks.write("Tasks/Water 2026-10-27.md", NEXT_TEXT);
    await mount();
    expect(rowsAt(NEXT)).toHaveLength(1);

    // The task is open and its next note has a row. A tick puts up a
    // pending row, finds the note, and its completion write waits.
    holdWrites = 1;
    await act(async () => {
      void store().toggle(taskRow(WATER));
    });
    await flush();
    const pending = pendingRow();

    await act(async () => {
      void store().toggle(pending);
    });
    await flush();
    await release();
    await flush(10);

    expect(store().failures).toEqual([]);
    expect(rowsAt(NEXT)).toHaveLength(1);
    expect(vault.hooks.read("Tasks/Water 2026-10-27.md")).toContain(
      "completed:",
    );
  });
});

describe("an evergreen tick", () => {
  it("shows no due while its write is held, and leaves none", async () => {
    vault.hooks.write("Dock/Study an artist.md", ARTIST_TEXT);
    await mount();
    holdWrites = 1;
    await act(async () => {
      void store().toggle(taskRow(ARTIST));
    });
    await flush();

    expect(taskRow(ARTIST).data?.completed).toBeDefined();
    expect(taskRow(ARTIST).data?.due).toBeUndefined();

    await release();
    await flush(8);

    expect(store().failures).toEqual([]);
    expect(taskRow(ARTIST).data?.due).toBeUndefined();
    expect(vault.hooks.read("Dock/Study an artist.md")).not.toContain("due:");
  });
});

describe("every task patch reads the note again", () => {
  const PLAIN =
    '---\nkind: "[[tasks]]"\ncreated: 2026-10-20\ntitle: Call\ndue: 2026-10-20\n---\n\nBody.\n';
  const PLAIN_URI = `${TASKS}/Call.md`;

  it("keeps an outside edit across an untick", async () => {
    vault.hooks.write(
      "Tasks/Call.md",
      PLAIN.replace("---\n\nBody.", "completed: 2026-10-26T09:00\n---\n\nBody."),
    );
    await mount();
    // The toggle reads the note once for the row, then again to patch.
    outsideEdit("Tasks/Call.md", 2, "An edit.\n");

    await act(async () => {
      await store().toggle(taskRow(PLAIN_URI));
    });
    await flush();

    const text = vault.hooks.read("Tasks/Call.md") ?? "";
    expect(text).toContain("An edit.\n");
    expect(text).not.toContain("completed:");
    expect(store().failures).toEqual([]);
  });

  it("keeps an outside edit across a field change", async () => {
    vault.hooks.write("Tasks/Call.md", PLAIN);
    await mount();
    outsideEdit("Tasks/Call.md", 1, "An edit.\n");

    await act(async () => {
      await store().patch(taskRow(PLAIN_URI), { due: "2026-10-27" });
    });
    await flush();

    const text = vault.hooks.read("Tasks/Call.md") ?? "";
    expect(text).toContain("An edit.\n");
    expect(text).toContain("due: 2026-10-27");
    expect(store().failures).toEqual([]);
  });

  it("keeps an outside edit across a reorder", async () => {
    vault.hooks.write("Tasks/Call.md", PLAIN);
    await mount();
    outsideEdit("Tasks/Call.md", 1, "An edit.\n");

    await act(async () => {
      await store().reorder([{ task: taskRow(PLAIN_URI), order: 1 }]);
    });
    await flush();

    const text = vault.hooks.read("Tasks/Call.md") ?? "";
    expect(text).toContain("An edit.\n");
    expect(text).toContain("order: 1");
    expect(store().failures).toEqual([]);
  });

  it("keeps an outside edit across a reorder's undo", async () => {
    vault.hooks.write("Tasks/Call.md", PLAIN);
    vault.hooks.write("Tasks/Bread.md", PLAIN.replace("Call", "Bread"));
    await mount();
    // The undo's first read of Call is its third read: two belong to
    // the write that the failed Bread write forces it to take back.
    outsideEdit("Tasks/Call.md", 3, "An edit.\n");
    failures.push({ op: "write", name: "Bread.md" });

    await act(async () => {
      await store().reorder([
        { task: taskRow(PLAIN_URI), order: 1 },
        { task: taskRow(`${TASKS}/Bread.md`), order: 2 },
      ]);
    });
    await flush();

    const text = vault.hooks.read("Tasks/Call.md") ?? "";
    expect(text).toContain("An edit.\n");
    expect(text).not.toContain("order:");
    expect(store().failures).toHaveLength(1);
  });
});
