/* eslint-disable react-hooks/globals */
// The Probe pattern: the test reads the provider's hooks through module
// bindings, which is the shape the rule forbids in app code.

// A press and a screen's write meet one task database. The store
// writes one transaction at a time, a read waits for pending writes,
// and both a press and a tap on the same task land.

import * as React from "react";
import {
  QueryClientProvider,
  type QueryClient,
} from "@tanstack/react-query";
import { act, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Press } from "@/lib/alerts/actions";
import { makeQueryClient } from "@/lib/react-query";
import { TasksProvider } from "@/stores/tasks/tasks-provider";
import { useStoreSnapshot, type StoreSnapshot } from "@/testing/store-snapshot";
import { sharedFakeAppFiles } from "@/testing/fake-app-files";
import { testTaskDb, type TestTaskDb } from "@/testing/task-db";
import type { TaskItem } from "@/types/task";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const CALL_TEXT =
  '---\nkind: "[[tasks]]"\ncreated: 2026-10-20\ntitle: Call\ndue: 2026-10-26T09:00\n---\n\nBody.\n';

let db: TestTaskDb;
let client: QueryClient | null = null;
let latest: StoreSnapshot | null = null;
let loads = 0;
let holding = false;
let gate: ReturnType<typeof Promise.withResolvers<void>> | null = null;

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

vi.mock("@/lib/alerts/old-alarm-state", () => ({
  retireOldAlarmState: async () => false,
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
  const counted = {
    ...db.store,
    load: async (signal?: AbortSignal) => {
      loads += 1;
      return db.store.load(signal);
    },
  };
  await act(async () => {
    render(
      <QueryClientProvider client={owned}>
        <TasksProvider store={counted}>
          <Probe />
        </TasksProvider>
      </QueryClientProvider>,
    );
  });
  await flush();
}

function press(overrides: Partial<Press> = {}): Press {
  return {
    taskId: db.idOf("Call"),
    action: { kind: "done" },
    name: "Call",
    at: Date.now(),
    ...overrides,
  };
}

async function release(): Promise<void> {
  const open = gate;
  gate = null;
  holding = false;
  await act(async () => {
    open?.resolve();
  });
  await flush();
}

beforeEach(() => {
  holding = false;
  gate = null;
  db = testTaskDb(
    { "Tasks/Call.md": CALL_TEXT },
    {
      hooks: {
        delay: () => (holding ? (gate ??= Promise.withResolvers<void>()).promise : Promise.resolve()),
        guard: () => undefined,
      },
    },
  );
  loads = 0;
  latest = null;
  client = null;
  sharedFakeAppFiles.reset();
});

afterEach(async () => {
  holding = false;
  gate?.resolve();
  gate = null;
  await flush();
});

describe("one lane for task writes", () => {
  it("lands a press and a tick on one task together", async () => {
    await mount();
    const { performAlertPress } = await import("./alert-actions");

    await act(async () => {
      void performAlertPress(
        db.store,
        press({ action: { kind: "reschedule", target: "2026-10-26T12:00" } }),
      );
      void store().toggle(row());
    });
    await flush();

    const text = db.read("Tasks/Call.md") ?? "";
    expect(text).toContain("completed:");
    expect(text).toContain("due: 2026-10-26T12:00");
    expect(store().tasks).toHaveLength(1);
  });

  it("makes a read wait for a pending write", async () => {
    await mount();
    const base = loads;
    holding = true;
    await act(async () => {
      void store().toggle(row());
    });
    await flush();

    let refreshing: Promise<void> = Promise.resolve();
    await act(async () => {
      refreshing = store().refresh();
    });
    await flush();
    expect(loads).toBe(base);

    await release();
    await act(async () => {
      await refreshing;
    });
    await flush();
    expect(loads).toBe(base + 1);
    expect(row().data?.completed).toBeDefined();
  });
});
