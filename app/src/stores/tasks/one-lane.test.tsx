/* eslint-disable react-hooks/globals */
// The Probe pattern: the test reads the provider's hooks through module
// bindings, which is the shape the rule forbids in app code.

// The one lane, as a screen meets it (ADR
// 20261210-how-the-app-writes-the-vault): a press and a tap on one note
// never write at once, a read waits for the lane, a press that starts
// behind a read cancels it and it runs once when the lane drains, and
// an editor's stale draft refuses instead of burying the press.

import * as React from "react";
import {
  QueryClientProvider,
  type QueryClient,
} from "@tanstack/react-query";
import { act, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Press } from "@/lib/alerts/press-file";
import type { VaultReader, VaultWriter } from "@/lib/vault/adapter";
import {
  MEMORY_ROOT,
  createMemoryVault,
  type MemoryVault,
} from "@/lib/vault/adapters/memory";
import { VaultProvider } from "@/lib/vault/vault-provider";
import { makeQueryClient } from "@/lib/react-query";
import { TasksProvider } from "@/stores/tasks/tasks-provider";
import { createVaultTaskStore } from "@/stores/tasks/vault-store";
import { useStoreSnapshot, type StoreSnapshot } from "@/testing/store-snapshot";
import { sharedFakeAppFiles } from "@/testing/fake-app-files";
import type { TaskItem } from "@/types/task";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const TASKS = `${MEMORY_ROOT}/Tasks`;
const CALL = `${TASKS}/Call.md`;
const CALL_TEXT =
  '---\nkind: "[[tasks]]"\ncreated: 2026-10-20\ntitle: Call\n---\n\nBody.\n';

let vault: MemoryVault;
let client: QueryClient | null = null;
let latest: StoreSnapshot | null = null;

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

/** One gate per vault read, taken in order. An ungated read runs. */
const readGates: Promise<void>[] = [];
let readCalls = 0;

vi.mock("./load-vault", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("./load-vault")>();
  return {
    ...actual,
    loadVault: async (adapter: VaultReader, root: string) => {
      readCalls += 1;
      const gate = readGates.shift();
      if (gate == null) {
        return actual.loadVault(adapter, root);
      }
      const snapshot = createMemoryVault(vault.hooks.files());
      await gate;
      return actual.loadVault(snapshot, root);
    },
  };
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

function gateNextRead(): () => void {
  const gate = Promise.withResolvers<void>();
  readGates.push(gate.promise);
  return gate.resolve;
}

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

let holds = 0;
const held: (() => void)[] = [];
let writesInFlight = 0;
let mostWrites = 0;

async function hold(): Promise<void> {
  if (holds === 0) {
    return;
  }
  holds -= 1;
  const gate = Promise.withResolvers<void>();
  held.push(gate.resolve);
  await gate.promise;
}

/** The vault as the store sees it, with writes held and counted. */
function instrumented(inner: MemoryVault): VaultWriter {
  return {
    ...inner,
    async write(uri, text) {
      writesInFlight += 1;
      mostWrites = Math.max(mostWrites, writesInFlight);
      await hold();
      try {
        await inner.write(uri, text);
      } finally {
        writesInFlight -= 1;
      }
    },
    async create(folderUri, fileName, text) {
      writesInFlight += 1;
      mostWrites = Math.max(mostWrites, writesInFlight);
      try {
        return await inner.create(folderUri, fileName, text);
      } finally {
        writesInFlight -= 1;
      }
    },
    async remove(uri) {
      writesInFlight += 1;
      mostWrites = Math.max(mostWrites, writesInFlight);
      try {
        return await inner.remove(uri);
      } finally {
        writesInFlight -= 1;
      }
    },
    async makeFolder(parentUri, name) {
      return inner.makeFolder(parentUri, name);
    },
  };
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

function row(): TaskItem {
  const found = store().tasks.find((task) => task.name === "Call");
  if (found == null) {
    throw new Error("Call is not in the store");
  }
  return found;
}

async function mount(): Promise<void> {
  client = makeQueryClient();
  const defaults = client.getDefaultOptions();
  client.setDefaultOptions({
    ...defaults,
    queries: { ...defaults.queries, retry: false },
  });
  const owned = client;
  const adapter = instrumented(vault);
  await act(async () => {
    render(
      <QueryClientProvider client={owned}>
        <VaultProvider adapter={adapter}>
          <TasksProvider>
            <Probe />
          </TasksProvider>
        </VaultProvider>
      </QueryClientProvider>,
    );
  });
  await flush();
}

let key = 0;

function press(overrides: Partial<Press> = {}): Press {
  key += 1;
  return {
    taskId: CALL,
    action: { kind: "done" },
    name: "Call",
    key: `press-${key}`,
    at: Date.now(),
    ...overrides,
  };
}

async function runPress(press: Press): Promise<void> {
  const { performAlertPress } = await import("./alert-actions");
  const store = createVaultTaskStore(instrumented(vault), MEMORY_ROOT);
  await performAlertPress(store, press);
}

async function release(): Promise<void> {
  await act(async () => {
    held.shift()?.();
  });
  await flush();
}

beforeEach(() => {
  vault = createMemoryVault({ "Tasks/Call.md": CALL_TEXT });
  readGates.length = 0;
  readCalls = 0;
  holds = 0;
  held.length = 0;
  writesInFlight = 0;
  mostWrites = 0;
  latest = null;
  client = null;
  key = 0;
  sharedFakeAppFiles.reset();
});

afterEach(async () => {
  await act(async () => {
    held.splice(0).forEach((resolve) => resolve());
    readGates.splice(0);
  });
  await flush();
});

describe("one lane for vault writes", () => {
  it("never overlaps a press and a tick on one note", async () => {
    await mount();
    holds = 2;
    const { performAlertPress } = await import("./alert-actions");
    const pressStore = createVaultTaskStore(instrumented(vault), MEMORY_ROOT);

    await act(async () => {
      void performAlertPress(
        pressStore,
        press({ action: { kind: "reschedule", target: "2026-10-26T09:00" } }),
      );
      void store().toggle(row());
    });
    await flush();

    expect(mostWrites).toBe(1);
    await release();
    await release();
    expect(mostWrites).toBe(1);
    const text = vault.hooks.read("Tasks/Call.md") ?? "";
    expect(text).toContain("completed:");
    expect(text).toContain("due: 2026-10-26T09:00");
  });

  it("makes a read wait for a press", async () => {
    await mount();
    const base = readCalls;
    holds = 1;
    await act(async () => {
      void runPress(press());
    });
    await flush();

    let refreshing: Promise<void> = Promise.resolve();
    await act(async () => {
      refreshing = store().refresh();
    });
    await flush();
    expect(readCalls).toBe(base);

    await release();
    await act(async () => {
      await refreshing;
    });
    await flush();
    expect(readCalls).toBe(base + 1);
    expect(row().data?.completed).toBeDefined();
  });

  it("reruns a read a press cancelled, once the lane is idle", async () => {
    await mount();
    const base = readCalls;
    const open = gateNextRead();
    let refreshing: Promise<void> = Promise.resolve();
    await act(async () => {
      refreshing = store().refresh();
    });
    await flush();
    expect(readCalls).toBe(base + 1);

    await act(async () => {
      void runPress(press());
    });
    open();
    await flush();

    expect(readCalls).toBe(base + 2);
    await act(async () => {
      await refreshing;
    });
    await flush();
    expect(row().data?.completed).toBeDefined();
  });

  it("runs one deferred read after two queued presses", async () => {
    await mount();
    const base = readCalls;
    const open = gateNextRead();
    let refreshing: Promise<void> = Promise.resolve();
    await act(async () => {
      refreshing = store().refresh();
    });
    await flush();
    expect(readCalls).toBe(base + 1);
    holds = 2;

    await act(async () => {
      void runPress(
        press({ action: { kind: "reschedule", target: "2026-10-26T09:00" } }),
      );
      void runPress(
        press({ action: { kind: "reschedule", target: "2026-10-27T09:00" } }),
      );
    });
    await flush();
    open();
    await flush();

    // The first press leaves the lane with the second already waiting,
    // so the lane never goes idle between them.
    await release();
    await flush();
    expect(readCalls).toBe(base + 1);

    await release();
    await flush();
    expect(readCalls).toBe(base + 2);
    await act(async () => {
      await refreshing;
    });
    await flush();
    expect(row().data?.due).toBe("2026-10-27T09:00");
  });

});
