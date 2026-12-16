/* eslint-disable react-hooks/globals */
// The Probe pattern: the test reads the provider's hooks through module
// bindings, which is the shape the rule forbids in app code.

// Reproductions of the data-layer audit findings, written as `it.fails`
// before the fixes: each asserted the behaviour we want, so it passed
// only while the bug was there. The ticket that fixed a finding turned
// its test into a plain `it`.
//
// Ticket 0052 (writes become mutations) fixed the store findings, and
// ticket 0051 (vault adapter) fixed the browser preview findings. The
// tests drive the store through the hooks a screen calls.
//
// The store runs on an in-memory task database (ADR
// 20261214-tasks-live-in-sqlite). A probe around it holds and fails
// calls and gates whole reads.

import * as React from "react";
import {
  QueryClientProvider,
  focusManager,
  type QueryClient,
} from "@tanstack/react-query";
import { act, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeQueryClient } from "@/lib/react-query";
import { storeProbe } from "@/testing/store-probe";
import { testTaskDb, type TestTaskDb } from "@/testing/task-db";
import { TasksProvider } from "@/stores/tasks/tasks-provider";
import type { TaskListData } from "@/stores/tasks/query";
import { useStoreSnapshot, type StoreSnapshot } from "@/testing/store-snapshot";
import type { TaskItem } from "@/types/task";
import { reorderItems } from "@/features/lists/lib/reorder";
import { parseCapture } from "@/features/capture/parse";
import { alertRingId } from "@/lib/alerts/rings";
import { PREVIEW_SEEDS } from "@/lib/vault/sample/seed";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const TASKS = "Tasks";

type Seed = Record<string, string>;

/** The database the store runs on, with reads and writes held or failed. */
const probe = storeProbe();
let db: TestTaskDb;

/** The files by path, the way the findings talk about them. */
const disk = {
  get: (path: string) => db.read(path) ?? undefined,
  set: (path: string, text: string) => db.write(path, text),
  keys: () => Object.keys(db.files()),
  entries: () =>
    Object.entries(db.files()).map(([path, text]) => [path, text] as const),
};

/** The alarm times the store asked the OS for. */
const scheduledAt: number[] = [];
/** The ids the OS was asked to replace. A repeat of one id replaces. */
const scheduledIds: string[] = [];

vi.mock("react-native", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-native")>()),
  Platform: { OS: "android" },
  AppState: {
    addEventListener: () => ({ remove: () => undefined }),
  },
}));

// The alarm code runs for real on a fake OS. A full rebuild always
// reads the OS schedule first, so that call counts the rebuilds.
const os = vi.hoisted(() => ({ fullSyncs: 0 }));
vi.mock("@/lib/notifications", () => ({
  ensureNotificationPermission: async () => true,
  ensureChannels: async () => undefined,
  refreshChannels: async () => undefined,
  scheduleRing: async (ring: { when: number; id: string }) => {
    scheduledAt.push(ring.when);
    scheduledIds.push(ring.id);
    return "alarm";
  },
  cancelScheduled: async () => undefined,
  listScheduledDetailed: async () => {
    os.fullSyncs += 1;
    return [];
  },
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

let latest: StoreSnapshot | null = null;
let client: QueryClient | null = null;
let onRender: ((tasks: TaskItem[]) => void) | null = null;

function Probe() {
  latest = useStoreSnapshot();
  onRender?.(latest.tasks);
  return null;
}

function store(): StoreSnapshot {
  if (latest == null) {
    throw new Error("the store has not rendered");
  }
  return latest;
}

function row(name = "Call"): TaskItem {
  const found = store().tasks.find((task) => task.name === name);
  if (found == null) {
    throw new Error(`the task ${name} is not in the store`);
  }
  return found;
}

function hasRow(name: string): boolean {
  return store().tasks.some((task) => task.name === name);
}

async function flush(turns = 4): Promise<void> {
  await act(async () => {
    for (let turn = 0; turn < turns; turn += 1) {
      const { promise, resolve } = Promise.withResolvers<void>();
      setTimeout(resolve, 0);
      await promise;
    }
  });
}

async function release(): Promise<void> {
  await act(async () => {
    probe.release();
  });
  await flush();
}

function mountOn(
  seed: Seed | string[],
  options: Parameters<typeof testTaskDb>[1] = {},
): TestTaskDb {
  return testTaskDb(seed, { hooks: probe.hooks, ...options });
}

async function show(instance: TestTaskDb): Promise<void> {
  db = instance;
  client = makeQueryClient();
  const defaults = client.getDefaultOptions();
  client.setDefaultOptions({
    ...defaults,
    queries: { ...defaults.queries, retry: false },
  });
  const owned = client;
  await act(async () => {
    render(
      <QueryClientProvider client={owned}>
        <TasksProvider store={probe.wrap(db.store)}>
          <Probe />
        </TasksProvider>
      </QueryClientProvider>,
    );
  });
  await flush();
}

async function mount(seed: Seed | string[]): Promise<void> {
  await show(mountOn(seed));
}

const CALL_TEXT = '---\nkind: "[[tasks]]"\ncreated: 2026-10-20\n---\n';
const WATER_TEXT =
  '---\nkind: "[[tasks]]"\ncreated: 2026-10-20\ndue: 2026-10-20\nrecurrence: FREQ=WEEKLY\n---\n';
const WATER = "Tasks/Water.md";

beforeEach(() => {
  probe.reset();
  os.fullSyncs = 0;
  scheduledAt.length = 0;
  scheduledIds.length = 0;
  onRender = null;
  latest = null;
  client = null;
});

afterEach(async () => {
  await act(async () => {
    probe.finish();
  });
  await flush();
});

describe("store races (ticket 0052)", () => {
  it("keeps a capture made while a read is in flight", async () => {
    await mount({ "Tasks/Call.md": CALL_TEXT });
    const open = probe.gateNextLoad();
    let refreshing: Promise<void> = Promise.resolve();
    await act(async () => {
      refreshing = store().refresh();
    });
    await flush();
    await act(async () => {
      await store().capture({ name: "Milk" }, { kind: "main" });
    });
    await flush();
    open();
    await act(async () => {
      await refreshing;
    });
    await flush();
    expect(hasRow("Milk")).toBe(true);
    expect(disk.get("Tasks/Milk.md")).toBeDefined();
  });

  it("shows a recurring tick before the new row lands", async () => {
    await mount({ "Tasks/Call.md": CALL_TEXT, [WATER]: WATER_TEXT });
    probe.holdWrites();
    await act(async () => {
      void store().toggle(row("Water"));
    });
    await flush();
    expect(row("Water").data?.completed).toBeDefined();
  });

  it("takes a double tap on a recurring task without an error", async () => {
    await mount({ "Tasks/Call.md": CALL_TEXT, [WATER]: WATER_TEXT });
    await act(async () => {
      const water = row("Water");
      void store().toggle(water);
      void store().toggle(water);
    });
    await flush(8);
    expect(store().failures).toEqual([]);
    expect(row("Water").data?.completed).toBeUndefined();
    expect(store().tasks).toHaveLength(2);
    expect(
      disk.keys().filter((path) => path.startsWith("Tasks/Water ")),
    ).toEqual([]);
    expect(disk.get(WATER)).not.toContain("completed:");
  });

  it("never lands a read that overlapped a write", async () => {
    await mount({ "Tasks/Call.md": CALL_TEXT });
    const opens = [
      probe.gateNextLoad(),
      probe.gateNextLoad(),
      probe.gateNextLoad(),
    ];
    let refreshing: Promise<void> = Promise.resolve();
    await act(async () => {
      refreshing = store().refresh();
    });
    await flush();
    const dues = ["2026-11-01", "2026-11-02", "2026-11-03"];
    for (const [index, due] of dues.entries()) {
      await act(async () => {
        await store().patch(row(), { due });
      });
      await flush();
      opens[index]();
      await flush();
    }
    await act(async () => {
      await refreshing;
    });
    await flush();
    expect(disk.get("Tasks/Call.md")).toContain("due: 2026-11-03");
    expect(row().data?.due).toBe("2026-11-03");
  });

  it("never shows an earlier tap over a later one", async () => {
    await mount({ "Tasks/Call.md": CALL_TEXT });
    probe.holdWrites(2);
    await act(async () => {
      void store().toggle(row());
      void store().toggle(row());
    });
    await flush();
    const seen: boolean[] = [];
    onRender = (tasks) => {
      const call = tasks.find((task) => task.name === "Call");
      seen.push(call?.data?.completed != null);
    };
    await release();
    await release();
    expect(row().data?.completed).toBeUndefined();
    expect(seen).not.toContain(true);
  });

  it("keeps a read that lands just before a tap", async () => {
    await mount({ "Tasks/Call.md": CALL_TEXT });
    const key = ["tasks"];
    const cache = client;
    if (cache == null) {
      throw new Error("no client");
    }
    const fresh = cache.getQueryData<TaskListData>(key);
    if (fresh == null) {
      throw new Error("no cached list");
    }
    disk.set("Tasks/Obsidian.md", CALL_TEXT);
    const outside: TaskItem = {
      ...fresh.tasks[0],
      id: db.idOf("Obsidian"),
      name: "Obsidian",
    };
    await act(async () => {
      cache.setQueryData<TaskListData>(key, {
        ...fresh,
        tasks: [...fresh.tasks, outside],
      });
      void store().toggle(fresh.tasks[0]);
    });
    await flush();
    expect(hasRow("Obsidian")).toBe(true);
    expect(hasRow("Call")).toBe(true);
  });

  it("keeps a failure on screen after an unrelated success", async () => {
    await mount({
      "Tasks/Call.md": CALL_TEXT,
      "Tasks/Bread.md": CALL_TEXT,
    });
    probe.failNext("write", "disk full");
    await act(async () => {
      await store().patch(row("Call"), { order: 1 });
    });
    await act(async () => {
      await store().patch(row("Bread"), { order: 2 });
    });
    await flush();
    expect(store().failures.map((entry) => entry.message)).toEqual([
      "disk full",
    ]);
  });

  it("rolls back a whole reorder drop when one write fails", async () => {
    await mount({
      "Tasks/Call.md": CALL_TEXT,
      "Tasks/Bread.md": CALL_TEXT,
      "Tasks/Eggs.md": CALL_TEXT,
    });
    const section = [row("Bread"), row("Call"), row("Eggs")];
    const changes = reorderItems(section, 2, 0);
    probe.failNext("write", "disk full", "Call.md");
    await act(async () => {
      await store().reorder(changes);
    });
    await flush();
    const orders = ["Bread", "Call", "Eggs"].map(
      (name) => row(name).data?.order,
    );
    expect(orders).toEqual([undefined, undefined, undefined]);
    for (const name of ["Bread", "Call", "Eggs"]) {
      expect(disk.get(`Tasks/${name}.md`)).not.toContain("order:");
    }
    expect(store().failures).toHaveLength(1);

    await act(async () => {
      await store().reorder(changes);
    });
    await flush();
    const landed = ["Bread", "Call", "Eggs"].map(
      (name) => row(name).data?.order,
    );
    expect(landed.join(",")).toBe("2,3,1");
  });

  it("keeps a captured row's id across a read", async () => {
    await mount({ "Tasks/Call.md": CALL_TEXT });
    await act(async () => {
      await store().capture({ name: "Milk" }, { kind: "main" });
    });
    await flush();
    const id = row("Milk").id;
    await act(async () => {
      await store().refresh();
    });
    await flush();
    expect(row("Milk").id).toBe(id);
  });

  it("lands a tick on a row whose file is still being created", async () => {
    await mount({ "Tasks/Call.md": CALL_TEXT });
    probe.holdWrites();
    let capturing: Promise<void> = Promise.resolve();
    await act(async () => {
      capturing = store().capture({ name: "Milk" }, { kind: "main" });
    });
    await flush();
    await act(async () => {
      void store().toggle(row("Milk"));
    });
    await release();
    await act(async () => {
      await capturing;
    });
    await flush();
    expect(row("Milk").data?.completed).toBeDefined();
    expect(disk.get("Tasks/Milk.md")).toContain("completed:");
  });

  it("reports a tick whose write fails and leaves the task open", async () => {
    await mount({ "Tasks/Call.md": CALL_TEXT });
    probe.failNext("write", "disk full");
    await act(async () => {
      await store().toggle(row());
    });
    await flush();
    expect(store().failures).toHaveLength(1);
    expect(row().data?.completed).toBeUndefined();
    expect(disk.get("Tasks/Call.md")).not.toContain("completed:");
  });

  it("leaves no next row when a recurring tick fails", async () => {
    await mount({ "Tasks/Call.md": CALL_TEXT, [WATER]: WATER_TEXT });
    probe.failNext("write", "disk full");
    await act(async () => {
      await store().toggle(row("Water"));
    });
    await flush();
    expect(
      disk.keys().filter((path) => path.startsWith("Tasks/Water ")),
    ).toEqual([]);
    expect(
      store().tasks.filter((task) => task.name !== "Call"),
    ).toHaveLength(1);
    expect(row("Water").data?.completed).toBeUndefined();
    expect(store().failures).toHaveLength(1);
  });

  it("rings only the parent when a recurring tick fails", async () => {
    await mount({
      [WATER]:
        '---\nkind: "[[tasks]]"\ncreated: 2026-10-20\ndue: 2099-01-01T09:00\nrecurrence: FREQ=DAILY\n---\n',
    });
    probe.failNext("write", "disk full");
    await act(async () => {
      await store().toggle(row("Water"));
    });
    await flush();
    const parentMinute = new Date(2099, 0, 1, 9, 0).getTime();
    expect(new Set(scheduledAt)).toEqual(new Set([parentMinute]));
    expect(new Set(scheduledIds)).toEqual(
      new Set([alertRingId(row("Water").id, parentMinute)]),
    );
    expect(store().failures).toHaveLength(1);
  });

  it("shows a retried tick as done after the tap before it failed", async () => {
    await mount({ "Tasks/Call.md": CALL_TEXT });
    probe.failNext("write", "disk full");
    await act(async () => {
      await store().toggle(row());
    });
    await flush();
    expect(store().failures).toHaveLength(1);
    expect(row().data?.completed).toBeUndefined();

    await act(async () => {
      void store().toggle(row());
      const [failure] = store().failures;
      if (failure.kind === "failure") {
        failure.retry();
      }
    });
    await flush();

    expect(disk.get("Tasks/Call.md")).toContain("completed:");
    expect(row().data?.completed).toBeDefined();
  });

  it("rebuilds alarms only after a database read", async () => {
    await mount({ "Tasks/Call.md": CALL_TEXT });
    const before = os.fullSyncs;
    for (const due of ["2026-11-01", "2026-11-02", "2026-11-03"]) {
      await act(async () => {
        await store().patch(row(), { due });
      });
      await flush();
    }
    expect(os.fullSyncs - before).toBe(0);
    await act(async () => {
      await store().refresh();
    });
    await flush();
    expect(os.fullSyncs - before).toBe(1);
  });
});

describe("preview and empty database (ticket 0051)", () => {
  it("keeps preview changes across a browser focus", async () => {
    await mount(PREVIEW_SEEDS);
    await act(async () => {
      await store().capture({ name: "Preview row" }, { kind: "main" });
    });
    await flush();
    await act(async () => {
      focusManager.setFocused(false);
      focusManager.setFocused(true);
    });
    await flush(8);
    expect(hasRow("Preview row")).toBe(true);
  });

  it("keeps the recurring sample valid after a no-op edit", async () => {
    await mount(PREVIEW_SEEDS);
    const sample = row("Supplements");
    await act(async () => {
      await store().edit(sample, {
        name: "Supplements",
        due: sample.data?.due ?? null,
        recurrence: sample.data?.recurrence ?? null,
        list: null,
        reminders: [],
        alertWeight: sample.data?.["alert weight"] ?? "quiet",
        body: "",
      });
    });
    await flush();
    expect(sample.data?.recurrence).toBe("FREQ=DAILY");
    expect(row("Supplements").data?.recurrence).toBe("FREQ=DAILY");
  });

  it("reads an empty database without adding any row", async () => {
    await mount({});

    expect(store().status).toBe("ready");
    expect(store().tasks).toHaveLength(0);
    expect(disk.keys()).toEqual([]);
  });

  it("writes the first capture into Tasks, and ticks it with no read", async () => {
    await mount({ "Inbox/Note.md": "a note" });
    const loads = probe.loads();

    await act(async () => {
      await store().capture({ name: "Milk" }, { kind: "main" });
    });
    await flush();

    expect(Object.keys(db.files())).toEqual(["Tasks/Milk.md"]);
    await act(async () => {
      await store().toggle(row("Milk"));
    });
    await flush();
    expect(store().failures).toEqual([]);
    expect(disk.get("Tasks/Milk.md")).toContain("completed:");
    expect(probe.loads()).toBe(loads);
  });

  it("keeps a typed name with a colon after a refresh", async () => {
    await mount(PREVIEW_SEEDS);
    await act(async () => {
      await store().capture({ name: "Pay bill: water" }, { kind: "main" });
    });
    await act(async () => {
      await store().refresh();
    });
    await flush();

    expect(hasRow("Pay bill: water")).toBe(true);
    expect(disk.get("Tasks/Pay bill water.md")).toContain(
      'title: "Pay bill: water"',
    );
  });

  it("ticks a recurring sample into a new row for its next date", async () => {
    await mount(PREVIEW_SEEDS);
    await act(async () => {
      await store().toggle(row("Supplements"));
    });
    await flush();

    const next = disk
      .keys()
      .filter((path) => path.startsWith(`${TASKS}/Supplements `));
    expect(next).toHaveLength(1);
    expect(disk.get(next[0])).toContain('recurrence previous: "[[Supplements]]"');
    expect(disk.get("Tasks/Supplements.md")).toContain("completed:");
    expect(store().failures).toEqual([]);
  });
});

describe("month-end recurrence (ticket 0066)", () => {
  async function dues(line: string, ticks: number): Promise<string[]> {
    await mount({});
    const parsed = parseCapture(line, new Date(2026, 9, 27));
    if (parsed == null) {
      throw new Error("the line did not parse");
    }
    await act(async () => {
      await store().capture(parsed, { kind: "main" });
    });
    await flush();
    const found: string[] = [];
    for (let n = 0; n <= ticks; n += 1) {
      const open = store().tasks.find(
        (task) => task.name === parsed.name && task.data?.completed == null,
      );
      if (open == null) {
        throw new Error("no open occurrence");
      }
      found.push(open.data?.due ?? "");
      if (n < ticks) {
        await act(async () => {
          await store().toggle(open);
        });
        await flush();
      }
    }
    expect(store().failures).toEqual([]);
    return found;
  }

  it("ticks a 31 January rent task through the short months", async () => {
    expect(await dues("pay rent every month 31 January 2027", 3)).toEqual([
      "2027-01-31",
      "2027-02-28",
      "2027-03-31",
      "2027-04-30",
    ]);
  });

  it("ticks a 30 January task into a common February", async () => {
    expect(await dues("pay rent every month 30 January 2027", 2)).toEqual([
      "2027-01-30",
      "2027-02-28",
      "2027-03-30",
    ]);
  });

  it("ticks a 29 January task into a common February", async () => {
    expect(await dues("pay rent every month 29 January 2027", 2)).toEqual([
      "2027-01-29",
      "2027-02-28",
      "2027-03-29",
    ]);
  });

  it("ticks a 29 January task into a leap February", async () => {
    expect(await dues("pay rent every month 29 January 2028", 2)).toEqual([
      "2028-01-29",
      "2028-02-29",
      "2028-03-29",
    ]);
  });

  it("gives every other month on 31 December 28 February next", async () => {
    expect(
      await dues("pay rent every other month 31 December 2026", 2),
    ).toEqual(["2026-12-31", "2027-02-28", "2027-04-30"]);
  });

  it("brings a yearly task due on 29 February back on 28 February", async () => {
    expect(await dues("renew every year 29 February 2028", 1)).toEqual([
      "2028-02-29",
      "2029-02-28",
    ]);
  });

  it("keeps FREQ=MONTHLY on a task due on the 15th", async () => {
    expect(await dues("pay rent every month 15 January 2027", 2)).toEqual([
      "2027-01-15",
      "2027-02-15",
      "2027-03-15",
    ]);
    expect(disk.get("Tasks/pay rent.md")).toContain("FREQ=MONTHLY");
    expect(disk.get("Tasks/pay rent.md")).not.toContain("BYMONTHDAY");
  });

  it("ticks a bare monthly note due on the 31st through February", async () => {
    await mount({
      "Tasks/Rent.md":
        '---\nkind: "[[tasks]]"\ncreated: 2026-10-20\ndue: 2027-01-31\nrecurrence: FREQ=MONTHLY\n---\n',
    });
    await act(async () => {
      await store().toggle(row("Rent"));
    });
    await flush();
    const next = disk.keys().find((path) => path.includes("Rent 2027-02-28"));
    expect(next).toBeDefined();
    expect(disk.get(next ?? "")).toContain("BYMONTHDAY=-1");
  });
});
