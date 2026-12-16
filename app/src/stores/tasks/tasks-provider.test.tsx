/* eslint-disable react-hooks/globals */
// The Probe pattern: the test reads the provider's hooks through
// module bindings, which is the shape the rule forbids in app code.
import * as React from "react";
import { QueryClientProvider } from "@tanstack/react-query";
import type { QueryClient } from "@tanstack/react-query";
import { act, render } from "@testing-library/react";
import { pendingChanges, type Clock, type Db } from "@monkey-tasks/schemas";
import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import type { AlertRing } from "@/lib/alerts/rings";

// The store's contract after ADR 0017 and ADR 0037: a tap changes the
// row before any database work, every write is a mutation in one scope,
// and the database is not read again after a write. The store runs on
// an in-memory database. A probe around it counts, holds and fails the
// calls, and gates the reads.

// Each render and update runs inside act, so React checks that none
// leaks out of it.
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("react-native", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-native")>()),
  Platform: {
    get OS() {
      return "android";
    },
    select: (options: Record<string, unknown>) =>
      options.android ?? options.default,
  },
  AppState: {
    addEventListener: () => ({ remove: () => undefined }),
  },
}));

// The alarm code runs for real on a fake OS that keeps a list of the
// alarms it holds.
const os = vi.hoisted(() => ({ alarms: new Map<string, AlertRing>() }));
vi.mock("@/lib/notifications", () => ({
  ensureNotificationPermission: async () => true,
  ensureChannels: async () => undefined,
  scheduleRing: async (ring: AlertRing) => {
    os.alarms.set(ring.id, ring);
    return ring.id;
  },
  cancelScheduled: async (id: string) => {
    os.alarms.delete(id);
  },
  listScheduledDetailed: async () =>
    [...os.alarms.values()].map((ring) => ({
      id: ring.id,
      data: { taskId: ring.taskId, base: ring.base, weight: ring.weight },
    })),
  listDeliveredDetailed: async () => [],
  dismissDelivered: async () => undefined,
}));

// The app's one store opens the database through these. A press that
// runs outside the screen goes through that store, so it opens the
// database the test made.
const opened = vi.hoisted(() => ({
  handle: null as { db: Db; clock: Clock } | null,
}));
vi.mock("@/lib/task-db/open", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/task-db/open")>()),
  prepareTaskDb: async () => undefined,
  openTaskDb: () => opened.handle!.db,
  openTaskClock: () => opened.handle!.clock,
}));

import { makeQueryClient } from "@/lib/react-query";
import { announcePull } from "@/lib/task-db/shared";
import { PREVIEW_SEEDS } from "@/lib/vault/sample/seed";
import { storeProbe } from "@/testing/store-probe";
import { useStoreSnapshot, type StoreSnapshot } from "@/testing/store-snapshot";
import { testTaskDb, type TestTaskDb } from "@/testing/task-db";
import type { Press } from "@/lib/alerts/press-file";
import type { TaskItem } from "@/types/task";
import type { DbStoreOptions } from "./db-store";
import { openTaskStore } from "./open-store";
import type { TaskListData } from "./query";
import { liveRowId } from "./rows";
import { spawnContent } from "./spawn";
import { TasksProvider } from "./tasks-provider";
import type { VaultFailure } from "./use-vault-failures";

const CALL_TEXT = '---\nkind: "[[tasks]]"\ncreated: 2026-10-20\n---\n\nBody.\n';
const FOCUS_TEXT = '---\nkind: "[[lists]]"\ncreated: 2026-10-20\n---\n';

const DONE_TEXT =
  '---\nkind: "[[tasks]]"\ncreated: 2026-10-20\ncompleted: 2026-10-25\n---\n\nBody.\n';

const REOPENED_TEXT =
  '---\nkind: "[[tasks]]"\ncreated: 2026-10-20\n---\n\nBody.\n';

type Seed = Record<string, string>;

function doneSeed(): Seed {
  return {
    "Tasks/Call.md": CALL_TEXT,
    "Tasks/Buy stamps.md": DONE_TEXT,
    "Tasks/Fix bike light.md": DONE_TEXT,
    "Tasks/Water the fern.md": DONE_TEXT,
    "Tasks/Lists/Focus.md": FOCUS_TEXT,
  };
}

function callSeed(): Seed {
  return {
    "Tasks/Call.md": CALL_TEXT,
    "Tasks/Lists/Focus.md": FOCUS_TEXT,
  };
}

const probe = storeProbe();
let db: TestTaskDb;
let latest: StoreSnapshot | null = null;
let queryClient: QueryClient | null = null;

function Probe() {
  latest = useStoreSnapshot();
  return null;
}

/**
 * React Query notifies its observers on a timer, not on the promise that
 * resolved the fetch, so a flush has to cross a macrotask before the
 * Probe renders the cache. A few turns cover a mutation whose write
 * chain settles and then reports.
 */
async function flush(): Promise<void> {
  await act(async () => {
    for (let turn = 0; turn < 3; turn += 1) {
      const { promise, resolve } = Promise.withResolvers<void>();
      setTimeout(resolve, 0);
      await promise;
    }
  });
}

function newClient(): QueryClient {
  const client = makeQueryClient();
  const defaults = client.getDefaultOptions();
  client.setDefaultOptions({
    ...defaults,
    queries: { ...defaults.queries, retry: false, gcTime: Infinity },
  });
  queryClient = client;
  return client;
}

async function show(client: QueryClient): Promise<void> {
  await act(async () => {
    render(
      <QueryClientProvider client={client}>
        <TasksProvider store={probe.wrap(db.store)}>
          <Probe />
        </TasksProvider>
      </QueryClientProvider>,
    );
  });
}

/** Mount the store on a new database holding `seed`. */
async function mount(
  seed: Seed | string[] = callSeed(),
  options: Partial<DbStoreOptions> = {},
): Promise<void> {
  db = testTaskDb(seed, { hooks: probe.hooks, ...options });
  opened.handle = db;
  await show(newClient());
  await flush();
}

function store(): StoreSnapshot {
  if (latest == null) {
    throw new Error("the store has not rendered");
  }
  return latest;
}

function row(): TaskItem {
  return byName("Call");
}

function byName(name: string): TaskItem {
  const task = latest?.tasks.find((item) => item.name === name);
  if (task == null) {
    throw new Error(`the task ${name} is not in the store`);
  }
  return task;
}

function cachedList(): TaskListData | undefined {
  return queryClient!.getQueryData<TaskListData>(["tasks"]);
}

function failures(): string[] {
  return store().failures.map((entry) => `${entry.label}: ${entry.message}`);
}

async function release(): Promise<void> {
  await act(async () => {
    probe.release();
    await Promise.resolve();
  });
  await flush();
}

function changes(): number {
  return pendingChanges(db.db).length;
}

function recurring(due: string, completed?: string): string {
  return [
    "---",
    'kind: "[[tasks]]"',
    "created: 2026-10-20",
    `due: ${due}`,
    "recurrence: FREQ=WEEKLY",
    ...(completed == null ? [] : [`completed: ${completed}`]),
    "---",
    "\nWater.\n",
  ].join("\n");
}

const SPAWN_FILE = "Tasks/Water plants 2026-10-27.md";
const FIRST_DUE = "2026-10-20";
const NEXT_DUE = "2026-10-27";

function waterFiles(): string[] {
  return Object.keys(db.files())
    .filter((path) => path.startsWith("Tasks/Water plants"))
    .sort();
}

function waterRows(tasks: TaskItem[] = store().tasks): string[] {
  return tasks
    .filter((item) => item.name === "Water plants")
    .map((item) => item.data?.due ?? "")
    .sort();
}

function parentRow(): TaskItem {
  const id = db.idOf("Water plants");
  const found = store().tasks.find((item) => item.id === id);
  if (found == null) {
    throw new Error("the Water plants parent is not in the store");
  }
  return found;
}

async function retryFailure(failure: VaultFailure): Promise<TaskItem[]> {
  let shown: TaskItem[] = [];
  await act(async () => {
    if (failure.kind === "failure") {
      failure.retry();
    }
    shown = cachedList()?.tasks ?? [];
  });
  await flush();
  return shown;
}

function spawnOf(body = "\nWater.\n"): string {
  return spawnContent(
    {
      title: "Water plants",
      previous: "Water plants",
      kind: "[[tasks]]",
      series: null,
      due: "2026-10-27",
      recurrence: "FREQ=WEEKLY",
      list: null,
      reminders: [],
      alertWeight: "quiet",
      body,
    },
    "2026-10-24",
  );
}

beforeEach(() => {
  probe.reset();
  os.alarms.clear();
  latest = null;
  queryClient = null;
});

afterEach(async () => {
  await act(async () => {
    probe.finish();
  });
  await flush();
});

describe("TasksProvider", () => {
  it("lands a toggle whose note moved on since it was read", async () => {
    await mount();
    db.write(
      "Tasks/Call.md",
      '---\nkind: "[[tasks]]"\ncreated: 2026-10-20\n---\n\nAn edit.\n',
    );

    await act(async () => {
      await store().toggle(row());
    });
    await flush();

    expect(failures()).toEqual([]);
    expect(row().data?.completed).toBeDefined();
    expect(row().body).toContain("An edit.");
    const text = db.read("Tasks/Call.md") ?? "";
    expect(text).toContain("An edit.");
    expect(text).toContain("completed:");
  });

  it("writes the local day and minute a task was ticked", async () => {
    await mount();
    const before = new Date();

    await act(async () => {
      await store().toggle(row());
    });
    await flush();

    const stamped = row().data?.completed;
    expect(stamped).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/);
    const days = [before, new Date()].map((day) =>
      [
        day.getFullYear(),
        String(day.getMonth() + 1).padStart(2, "0"),
        String(day.getDate()).padStart(2, "0"),
      ].join("-"),
    );
    expect(days).toContain(stamped?.slice(0, 10));
    expect(db.read("Tasks/Call.md")).toContain(`completed: ${stamped}`);
  });

  it("ticks the row before the write lands, and does not read the database", async () => {
    await mount();
    expect(probe.loads()).toBe(1);
    const toggleBeforeTick = store().toggle;
    const revBefore = row().rev;
    probe.holdWrites();

    await act(async () => {
      void store().toggle(row());
    });
    await flush();

    expect(probe.writes()).toBe(1);
    expect(db.read("Tasks/Call.md")).not.toContain("completed:");
    expect(row().data?.completed).toBeDefined();
    expect(row().rev).not.toBe(revBefore);
    const cachedRow = cachedList()?.tasks.find((item) => item.name === "Call");
    expect(cachedRow?.data?.completed).toBeDefined();
    expect(store().toggle).toBe(toggleBeforeTick);
    expect(probe.loads()).toBe(1);

    await release();
    expect(db.read("Tasks/Call.md")).toContain("completed:");
    expect(probe.loads()).toBe(1);
  });

  it("re-reads when a write lands while the read runs", async () => {
    await mount();
    const booted = probe.loads();
    const open = probe.gateNextLoad();

    let refreshing: Promise<void> = Promise.resolve();
    await act(async () => {
      refreshing = store().refresh();
    });
    await flush();
    expect(probe.loads()).toBe(booted + 1);

    await act(async () => {
      void store().toggle(row());
    });
    await flush();

    open();
    await act(async () => {
      await refreshing;
    });
    await flush();
    expect(probe.loads()).toBe(booted + 2);
    expect(row().data?.completed).toBeDefined();
  });

  it("settles two quick taps on one task at once, and writes nothing when they end where the task is", async () => {
    await mount();
    const text = db.read("Tasks/Call.md");
    const before = changes();

    await act(async () => {
      await Promise.all([store().toggle(row()), store().toggle(row())]);
    });
    await flush();

    expect(row().data?.completed).toBeUndefined();
    expect(changes()).toBe(before);
    expect(db.read("Tasks/Call.md")).toBe(text);
    expect(probe.loads()).toBe(1);
  });

  it("captures a row, and reads no rows to do it", async () => {
    await mount();
    const before = store().tasks.length;

    await act(async () => {
      await store().capture(
        {
          name: "Water plants",
          due: "2026-10-23",
        },
        { kind: "main" },
      );
    });
    await flush();

    expect(store().tasks.length).toBe(before + 1);
    const captured = byName("Water plants");
    const text = db.read("Tasks/Water plants.md") ?? "";
    expect(text).toContain("due: 2026-10-23");
    expect(captured.id).toBe(db.idOf("Water plants"));
    expect(probe.loads()).toBe(1);
  });

  it("captures a board deed into Deeds", async () => {
    await mount();

    await act(async () => {
      await store().capture({ name: "Trim the hedge" }, { kind: "board" });
    });
    await flush();

    const captured = byName("Trim the hedge");
    expect(db.read("Deeds/Trim the hedge.md")).not.toBeNull();
    expect(db.read("Tasks/Trim the hedge.md")).toBeNull();
    expect(captured.data?.kind).toBe("[[deeds]]");
    expect(captured.data?.status).toBe("[[backlog]]");
  });

  it("keeps the typed name when its name is taken", async () => {
    await mount();

    await act(async () => {
      await store().capture({ name: "Call", due: "2026-10-23" }, { kind: "main" });
    });
    await flush();

    expect(Object.keys(db.files()).sort()).toEqual([
      "Tasks/Call (1).md",
      "Tasks/Call.md",
      "Tasks/Lists/Focus.md",
    ]);
    const made = db.read("Tasks/Call (1).md") ?? "";
    expect(made).toContain("title: Call");
    const captured = store().tasks.find(
      (item) => item.id === db.idOf("Call (1)"),
    );
    expect(captured?.data?.title).toBe("Call");
  });

  it("edits the row by id and keeps the list tabs", async () => {
    await mount();
    const before = row();

    await act(async () => {
      await store().edit(before, {
        name: "Call",
        due: "2026-10-25",
        recurrence: null,
        list: "Focus",
        reminders: [],
        alertWeight: "harsh",
        body: "\nNew body.\n",
      });
    });
    await flush();

    const after = row();
    const text = db.read("Tasks/Call.md") ?? "";
    expect(after.id).toBe(before.id);
    expect(after.data?.due).toBe("2026-10-25");
    expect(after.body).toBe("\nNew body.\n");
    expect(probe.writes()).toBe(1);
    expect(text).toContain("due: 2026-10-25");
    expect(cachedList()?.lists.map((item) => item.name)).toEqual(["Focus"]);
    expect(probe.loads()).toBe(1);
  });

  it("leaves the row in place when an edit fails", async () => {
    await mount();
    const before = row();
    const text = db.read("Tasks/Call.md");
    const editBeforeFailure = store().edit;
    probe.failNext("write", "disk full");

    await act(async () => {
      await expect(
        store().edit(before, {
          name: "Call",
          due: "2026-10-25",
          recurrence: null,
          list: null,
          reminders: [],
          alertWeight: "harsh",
          body: before.body,
        }),
      ).rejects.toThrow("disk full");
    });
    await flush();

    const after = row();
    expect(after.rev).toBe(before.rev);
    expect(db.read("Tasks/Call.md")).toBe(text);
    expect(after.data?.due).toBeUndefined();
    expect(after.name).toBe("Call");
    expect(failures()).toEqual([]);
    expect(store().edit).toBe(editBeforeFailure);
  });

  it("edits a sample row and keeps its id", async () => {
    await mount(PREVIEW_SEEDS);
    expect(probe.loads()).toBe(1);
    const before = byName("Water the plants");

    await act(async () => {
      await store().edit(before, {
        name: "Water the ferns",
        due: "2026-10-30",
        recurrence: null,
        list: "Focus",
        reminders: ["2026-10-30T09:00"],
        alertWeight: before.data?.["alert weight"] ?? "harsh",
        body: "\nNew body.\n",
      });
    });
    await flush();

    const edited = cachedList()?.tasks.find((item) => item.id === before.id);
    expect(edited?.name).toBe("Water the ferns");
    expect(
      cachedList()?.tasks.filter((item) => item.name === "Water the plants"),
    ).toEqual([]);
    expect(edited?.body).toBe("\nNew body.\n");
    expect(edited?.data?.kind).toBe("[[tasks]]");
    expect(edited?.data?.created).toBeDefined();
    expect(edited?.data?.due).toBe("2026-10-30");
    expect(edited?.data?.list).toBe("[[Focus]]");
    expect(edited?.data?.reminders).toEqual(["2026-10-30T09:00"]);
    expect(failures()).toEqual([]);
    expect(db.read("Tasks/Water the plants.md")).toContain("due: 2026-10-30");
    expect(probe.loads()).toBe(1);
  });
});

describe("delete and Undo", () => {
  const REMINDED_TEXT =
    '---\nkind: "[[tasks]]"\ncreated: 2026-10-20\nreminders:\n  - 2099-01-01T09:00\n---\n\nBody.\n';

  it("removes the task and its row, and hands back what Undo needs", async () => {
    await mount();
    const before = row();
    let deleted: Awaited<ReturnType<StoreSnapshot["remove"]>> | undefined;

    await act(async () => {
      deleted = await store().remove(before);
    });
    await flush();

    expect(db.read("Tasks/Call.md")).toBeNull();
    expect(store().tasks.map((item) => item.name)).toEqual([]);
    expect(deleted?.row.id).toBe(before.id);
    expect(failures()).toEqual([]);
  });

  it("puts the row back when the remove fails", async () => {
    await mount();
    const before = row();
    const text = db.read("Tasks/Call.md");
    probe.failNext("remove", "locked");

    await act(async () => {
      await expect(store().remove(before)).rejects.toThrow("locked");
    });
    await flush();

    expect(row().rev).toBe(before.rev);
    expect(db.read("Tasks/Call.md")).toBe(text);
  });

  it("brings the exact task back on Undo", async () => {
    await mount();
    const before = row();
    const text = db.read("Tasks/Call.md");

    await act(async () => {
      const deleted = await store().remove(before);
      await store().restore(deleted);
    });
    await flush();

    expect(db.read("Tasks/Call.md")).toBe(text);
    expect(row().id).toBe(before.id);
    expect(row().rev).toBe(before.rev);
  });

  it("takes the row away again when the restore fails", async () => {
    await mount();
    const before = row();
    let deleted: Awaited<ReturnType<StoreSnapshot["remove"]>> | undefined;
    await act(async () => {
      deleted = await store().remove(before);
    });
    db.reset({});

    await act(async () => {
      await expect(store().restore(deleted!)).rejects.toThrow(
        "the deleted task is gone",
      );
    });
    await flush();

    expect(store().tasks).toEqual([]);
    expect(db.read("Tasks/Call.md")).toBeNull();
  });

  it("cancels a deleted task's alarm and rings it again after Undo", async () => {
    await mount({ "Tasks/Call.md": REMINDED_TEXT });
    await act(async () => {
      await store().edit(row(), {
        name: "Call",
        due: null,
        recurrence: null,
        list: null,
        reminders: ["2099-01-02T09:00"],
        alertWeight: "harsh",
        body: "\nBody.\n",
      });
    });
    await flush();
    const ringing = () => [...os.alarms.values()].map((ring) => ring.base);
    expect(ringing()).toEqual([new Date(2099, 0, 2, 9, 0).getTime()]);

    let deleted: Awaited<ReturnType<StoreSnapshot["remove"]>> | undefined;
    await act(async () => {
      deleted = await store().remove(row());
    });
    await flush();
    expect(ringing()).toEqual([]);

    await act(async () => {
      await store().restore(deleted!);
    });
    await flush();
    expect(ringing()).toEqual([new Date(2099, 0, 2, 9, 0).getTime()]);
  });
});

describe("database writes are mutations (ADR 0037)", () => {
  it("rolls back only its own row, and leaves a later tap on it alone", async () => {
    await mount({
      "Tasks/Call.md": CALL_TEXT,
      "Tasks/Bread.md": CALL_TEXT,
    });
    probe.holdWrites();
    probe.failNext("write", "disk full");
    await act(async () => {
      void store().toggle(row());
    });
    await flush();
    await act(async () => {
      void store().patch(row(), { due: "2026-11-01" });
      void store().toggle(byName("Bread"));
    });
    await flush();

    await release();

    expect(row().data?.due).toBe("2026-11-01");
    expect(row().data?.completed).toBeUndefined();
    expect(byName("Bread").data?.completed).toBeDefined();
    expect(db.read("Tasks/Call.md")).toContain("due: 2026-11-01");
    expect(db.read("Tasks/Call.md")).not.toContain("completed:");
    expect(failures()).toEqual(["tick: disk full"]);
  });

  it("makes a read that starts during a write wait for it", async () => {
    await mount();
    probe.holdWrites();
    await act(async () => {
      void store().toggle(row());
    });
    await flush();

    let refreshing: Promise<void> = Promise.resolve();
    await act(async () => {
      refreshing = store().refresh();
    });
    await flush();
    expect(probe.loads()).toBe(1);

    await release();
    await act(async () => {
      await refreshing;
    });
    await flush();
    expect(probe.loads()).toBe(2);
    expect(row().data?.completed).toBeDefined();
  });

  it("runs a read the writes cancelled once, after the last write settles", async () => {
    await mount();
    const open = probe.gateNextLoad();
    await act(async () => {
      void store().refresh();
    });
    await flush();
    expect(probe.loads()).toBe(2);

    probe.holdWrites();
    await act(async () => {
      void store().toggle(row());
      void store().patch(row(), { due: "2026-11-01" });
    });
    await flush();
    open();
    await flush();
    expect(probe.loads()).toBe(2);

    await release();
    expect(probe.loads()).toBe(3);
    expect(row().data?.completed).toBeDefined();
    expect(row().data?.due).toBe("2026-11-01");
  });

  it("shows a captured row before it lands, then names it by its id", async () => {
    await mount();
    probe.holdWrites();
    let capturing: Promise<void> = Promise.resolve();
    await act(async () => {
      capturing = store().capture({ name: "Milk" }, { kind: "main" });
    });
    await flush();

    const pending = byName("Milk");
    expect(pending.id).toMatch(/^pending:\/\//);
    expect(db.read("Tasks/Milk.md")).toBeNull();

    await release();
    await act(async () => {
      await capturing;
    });
    await flush();

    const landed = byName("Milk");
    expect(landed.id).toBe(db.idOf("Milk"));
    expect(latest?.tasks.filter((item) => item.name === "Milk")).toHaveLength(1);
    expect(liveRowId(pending.id)).toBe(landed.id);
    expect(db.read("Tasks/Milk.md")).not.toBeNull();
  });

  it("rings a captured task under its id, never under the pending id", async () => {
    await mount();
    probe.holdWrites();
    let capturing: Promise<void> = Promise.resolve();
    await act(async () => {
      capturing = store().capture(
        {
          name: "Milk",
          due: "2099-01-02T09:00",
          reminders: ["2099-01-02T09:00"],
        },
        { kind: "main" },
      );
    });
    await flush();
    expect(byName("Milk").id).toMatch(/^pending:\/\//);
    expect([...os.alarms.values()]).toEqual([]);

    await release();
    await act(async () => {
      await capturing;
    });
    await flush();

    expect([...os.alarms.values()].map((ring) => ring.taskId)).toEqual([
      db.idOf("Milk"),
    ]);
  });

  it("rings a spawned successor under its id, never under the pending id", async () => {
    await mount({
      "Tasks/Water plants.md": recurring("2099-01-02T09:00").replace(
        "recurrence: FREQ=WEEKLY",
        "recurrence: FREQ=WEEKLY\nreminders:\n  - 2099-01-02T09:00",
      ),
    });

    await act(async () => {
      await store().toggle(byName("Water plants"));
    });
    await flush();

    const ids = [...os.alarms.values()].map((ring) => ring.taskId);
    expect(ids).toEqual([db.idOf("Water plants 2099-01-09")]);
    expect(ids.some((id) => id.startsWith("pending://"))).toBe(false);
  });

  it("keeps a renamed task's ring under the id it had", async () => {
    await mount({
      "Tasks/Call.md":
        '---\nkind: "[[tasks]]"\ncreated: 2026-10-20\nreminders:\n  - 2099-01-02T09:00\n---\n\nBody.\n',
    });
    const id = row().id;
    await act(async () => {
      await store().edit(row(), {
        name: "Call Mum",
        due: null,
        recurrence: null,
        list: null,
        reminders: ["2099-01-02T09:00"],
        alertWeight: "harsh",
        body: "\nBody.\n",
      });
    });
    await flush();

    expect(byName("Call Mum").id).toBe(id);
    expect([...os.alarms.values()].map((ring) => ring.taskId)).toEqual([id]);
  });

  it("lands two captures made in one tap", async () => {
    await mount({ "Inbox/Note.md": "a note" });
    await act(async () => {
      void store().capture({ name: "Milk" }, { kind: "main" });
      void store().capture({ name: "Eggs" }, { kind: "main" });
    });
    await flush();

    expect(Object.keys(db.files()).sort()).toEqual([
      "Tasks/Eggs.md",
      "Tasks/Milk.md",
    ]);
    expect(store().tasks.map((item) => item.name).sort()).toEqual([
      "Eggs",
      "Milk",
    ]);
  });

  it("keeps a failure listed until it is dismissed", async () => {
    await mount({
      "Tasks/Call.md": CALL_TEXT,
      "Tasks/Bread.md": CALL_TEXT,
    });
    probe.failEvery("write", "disk full");
    await act(async () => {
      await store().toggle(row());
    });
    await flush();
    expect(failures()).toEqual(["tick: disk full"]);
    expect(row().data?.completed).toBeUndefined();

    probe.heal();
    await act(async () => {
      await store().toggle(byName("Bread"));
    });
    await flush();
    expect(failures()).toEqual(["tick: disk full"]);

    await act(async () => {
      store().failures[0].dismiss();
    });
    await flush();
    expect(failures()).toEqual([]);
  });

  it("retries the same write", async () => {
    await mount();
    probe.failEvery("write", "disk full");
    await act(async () => {
      await store().toggle(row());
    });
    await flush();
    const [failure] = store().failures;
    expect(failure.kind).toBe("failure");
    expect(row().data?.completed).toBeUndefined();

    probe.heal();
    await act(async () => {
      if (failure.kind === "failure") {
        failure.retry();
      }
    });
    await flush();

    expect(failures()).toEqual([]);
    expect(row().data?.completed).toBeDefined();
    expect(db.read("Tasks/Call.md")).toContain("completed:");
    expect(probe.loads()).toBe(2);
  });
});

describe("recurring completion", () => {
  const water = (): Seed => ({
    "Tasks/Water plants.md": recurring("2026-10-20"),
  });

  it("completes the occurrence and makes the next row in one write", async () => {
    await mount(water());

    await act(async () => {
      await store().toggle(byName("Water plants"));
    });
    await flush();

    const made = db.read(SPAWN_FILE) ?? "";
    expect(made).toContain("title: Water plants");
    expect(made).toContain('recurrence previous: "[[Water plants]]"');
    expect(made).toContain("due: 2026-10-27");

    const old = store().tasks.find(
      (item) => item.id === db.idOf("Water plants"),
    );
    expect(old?.data?.completed).toBeDefined();
    expect(old?.data?.due).toBe(FIRST_DUE);
    expect(waterRows()).toEqual([FIRST_DUE, NEXT_DUE]);
    expect(db.read("Tasks/Water plants.md")).toContain("completed:");
  });

  it("leaves the old task open and makes no next row when the next row cannot be made", async () => {
    await mount(water());
    const before = changes();
    probe.failNext("create", "no space");

    await act(async () => {
      await store().toggle(byName("Water plants"));
    });
    await flush();

    expect(changes()).toBe(before);
    expect(byName("Water plants").data?.completed).toBeUndefined();
    expect(waterRows()).toEqual([FIRST_DUE]);
    expect(waterFiles()).toEqual(["Tasks/Water plants.md"]);
    expect(failures()).toEqual(["tick: no space"]);
  });

  it("leaves nothing behind when the completion write fails", async () => {
    await mount(water());
    const before = changes();
    probe.failNext("write", "disk full");

    await act(async () => {
      await store().toggle(byName("Water plants"));
    });
    await flush();

    expect(changes()).toBe(before);
    expect(db.read(SPAWN_FILE)).toBeNull();
    expect(byName("Water plants").data?.completed).toBeUndefined();
    expect(waterRows()).toEqual([FIRST_DUE]);
    expect(failures()).toEqual(["tick: disk full"]);
  });

  it("makes no second next row when a stale tick is retried", async () => {
    await mount(water());
    probe.failNext("write", "disk full");
    await act(async () => {
      await store().toggle(byName("Water plants"));
    });
    await flush();
    const [failure] = store().failures;
    expect(failure.kind).toBe("failure");

    await act(async () => {
      await store().toggle(byName("Water plants"));
    });
    await flush();
    expect(db.read(SPAWN_FILE)).not.toBeNull();
    const before = changes();

    const shown = await retryFailure(failure);

    expect(waterRows(shown)).toEqual([FIRST_DUE, NEXT_DUE]);
    expect(waterFiles()).toEqual([SPAWN_FILE, "Tasks/Water plants.md"]);
    expect(changes()).toBe(before);
    expect(waterRows()).toEqual([FIRST_DUE, NEXT_DUE]);
    expect(byName("Water plants").data?.completed).toBeDefined();
    expect(failures()).toEqual([]);
  });

  it("writes nothing when a stale untick is retried", async () => {
    await mount(water());
    await act(async () => {
      await store().toggle(parentRow());
    });
    await flush();
    expect(waterFiles()).toEqual([SPAWN_FILE, "Tasks/Water plants.md"]);

    probe.rejectNext("tick", "disk full");
    await act(async () => {
      await store().toggle(parentRow());
    });
    await flush();
    const [failure] = store().failures;
    expect(failure.kind).toBe("failure");

    await act(async () => {
      await store().toggle(parentRow());
    });
    await flush();
    expect(waterFiles()).toEqual(["Tasks/Water plants.md"]);
    const before = changes();

    await retryFailure(failure);

    expect(changes()).toBe(before);
    expect(waterFiles()).toEqual(["Tasks/Water plants.md"]);
    expect(parentRow().data?.completed).toBeUndefined();
    expect(failures()).toEqual([]);
  });

  it("makes one next row when a tick fails twice and is retried", async () => {
    await mount(water());
    probe.failNext("write", "disk full");
    await act(async () => {
      await store().toggle(byName("Water plants"));
    });
    await flush();
    const [failure] = store().failures;
    expect(failure.kind).toBe("failure");
    expect(waterRows()).toEqual([FIRST_DUE]);

    probe.failNext("write", "disk full");
    let shown = await retryFailure(failure);
    expect(waterRows(shown)).toEqual([FIRST_DUE, NEXT_DUE]);
    expect(waterRows()).toEqual([FIRST_DUE]);
    expect(waterFiles()).toEqual(["Tasks/Water plants.md"]);
    const [again] = store().failures;
    expect(failures()).toEqual(["tick: disk full"]);

    shown = await retryFailure(again);

    expect(waterRows(shown)).toEqual([FIRST_DUE, NEXT_DUE]);
    expect(waterFiles()).toEqual([SPAWN_FILE, "Tasks/Water plants.md"]);
    expect(db.read("Tasks/Water plants.md")).toContain("completed:");
    expect(waterRows()).toEqual([FIRST_DUE, NEXT_DUE]);
    const ids = store().tasks.map((item) => item.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(failures()).toEqual([]);
  });

  it("takes back an untouched next row when the occurrence reopens", async () => {
    await mount(water());
    await act(async () => {
      await store().toggle(parentRow());
    });
    await flush();
    expect(waterFiles()).toEqual([SPAWN_FILE, "Tasks/Water plants.md"]);

    await act(async () => {
      await store().toggle(parentRow());
    });
    await flush();

    expect(db.read(SPAWN_FILE)).toBeNull();
    expect(parentRow().data?.completed).toBeUndefined();
    expect(waterRows()).toEqual([FIRST_DUE]);
    expect(failures()).toEqual([]);
  });

  it("leaves an edited next row alone when the occurrence reopens", async () => {
    await mount(water());
    await act(async () => {
      await store().toggle(parentRow());
    });
    await flush();
    db.write(SPAWN_FILE, spawnOf("\nEdited.\n"));

    await act(async () => {
      await store().toggle(parentRow());
    });
    await flush();

    expect(db.read(SPAWN_FILE)).toContain("Edited.");
    expect(waterRows()).toEqual([FIRST_DUE, NEXT_DUE]);
    expect(
      store().tasks.find((item) => item.id === db.idOf("Water plants"))?.data
        ?.completed,
    ).toBeUndefined();
    const [notice] = store().failures;
    expect(notice.kind).toBe("notice");
    expect(notice.message).toContain("edited");
  });

  it("removes exactly the done tasks it was handed, then reads the database", async () => {
    await mount(doneSeed());
    const before = probe.loads();

    await act(async () => {
      await store().clear([byName("Buy stamps"), byName("Water the fern")]);
    });
    await flush();

    expect(db.read("Tasks/Buy stamps.md")).toBeNull();
    expect(db.read("Tasks/Water the fern.md")).toBeNull();
    expect(db.read("Tasks/Fix bike light.md")).not.toBeNull();
    expect(
      store()
        .tasks.map((item) => item.name)
        .sort(),
    ).toEqual(["Call", "Fix bike light"]);
    expect(probe.loads()).toBe(before + 1);
    expect(failures()).toEqual([]);
  });

  it("rolls back a clear that failed and lists a retry", async () => {
    let failing = false;
    await mount(doneSeed(), {
      fault: (point) => {
        if (failing && point === "after-row") {
          throw new Error("locked");
        }
      },
    });
    failing = true;
    const before = db.files();

    await act(async () => {
      await store().clear([byName("Buy stamps"), byName("Fix bike light")]);
    });
    await flush();

    expect(db.files()).toEqual(before);
    expect(
      store()
        .tasks.map((item) => item.name)
        .sort(),
    ).toEqual(["Buy stamps", "Call", "Fix bike light", "Water the fern"]);
    expect(failures()).toEqual(["clear completed: locked"]);

    failing = false;
    const [failure] = store().failures;
    await retryFailure(failure);
    expect(failures()).toEqual([]);
    expect(
      store()
        .tasks.map((item) => item.name)
        .sort(),
    ).toEqual(["Call", "Water the fern"]);
  });

  it("keeps a task another app reopened while the confirmation was up", async () => {
    await mount(doneSeed());
    db.write("Tasks/Fix bike light.md", REOPENED_TEXT);

    await act(async () => {
      await store().clear([
        byName("Buy stamps"),
        byName("Fix bike light"),
        byName("Water the fern"),
      ]);
    });
    await flush();

    expect(db.read("Tasks/Buy stamps.md")).toBeNull();
    expect(db.read("Tasks/Water the fern.md")).toBeNull();
    expect(db.read("Tasks/Fix bike light.md")).not.toContain("completed:");
    expect(byName("Fix bike light").data?.completed).toBeUndefined();
    const [notice] = store().failures;
    expect(notice.kind).toBe("notice");
    expect(notice.message).toBe("1 of 3 completed tasks stayed: it was reopened");
  });

  it("reports a clear whose tasks were all reopened as a notice, not a retry", async () => {
    await mount(doneSeed());
    db.write("Tasks/Buy stamps.md", REOPENED_TEXT);

    await act(async () => {
      await store().clear([byName("Buy stamps")]);
    });
    await flush();

    expect(db.read("Tasks/Buy stamps.md")).not.toContain("completed:");
    expect(byName("Buy stamps").data?.completed).toBeUndefined();
    const [notice] = store().failures;
    expect(notice.kind).toBe("notice");
    expect(notice.message).toBe("1 of 1 completed tasks stayed: it was reopened");
  });

  it("keeps a task another device removed while the confirmation was up", async () => {
    await mount(doneSeed());
    const gone = byName("Fix bike light");
    db.db.run("UPDATE tasks SET deleted=1 WHERE id=?", gone.id);

    await act(async () => {
      await store().clear([
        byName("Buy stamps"),
        gone,
        byName("Water the fern"),
      ]);
    });
    await flush();

    expect(db.read("Tasks/Buy stamps.md")).toBeNull();
    expect(db.read("Tasks/Water the fern.md")).toBeNull();
    const [notice] = store().failures;
    expect(notice.kind).toBe("notice");
    expect(notice.message).toBe("1 of 3 completed tasks stayed: its task is gone");
    expect(store().tasks.map((item) => item.name)).toEqual(["Call"]);
  });
});

describe("deeds", () => {
  const DEED_TEXT = [
    "---",
    'kind: "[[deeds]]"',
    'status: "[[active]]"',
    "created: 2026-09-12",
    "due: 2026-10-28",
    'parent deed: "[[Garden]]"',
    "categories:",
    '  - "[[digital]]"',
    "types:",
    '  - "[[project]]"',
    'after: "[[Order things]]"',
    "---",
    "",
    "Water the beds.",
    "",
  ].join("\n");

  const REFERENCE_TEXT = [
    "---",
    'kind: "[[deeds]]"',
    'parent deed: "[[Garden]]"',
    "---",
    "",
    "Ideas that wait.",
    "",
  ].join("\n");

  const DEED = "Deeds/Water the beds.md";

  async function mountDeeds(): Promise<void> {
    await mount({
      "Tasks/Call.md": CALL_TEXT,
      "Deeds/Water the beds.md": DEED_TEXT,
      "Deeds/Brainstorm.md": REFERENCE_TEXT,
    });
  }

  it("keeps a deed with no status out of the rows", async () => {
    await mountDeeds();

    expect(store().tasks.map((task) => task.name)).toEqual([
      "Call",
      "Water the beds",
    ]);
    expect(db.read(DEED)).not.toBeNull();
    expect(byName("Water the beds").data?.status).toBe("[[active]]");
  });

  it("ticks a deed done, then reopens it as active", async () => {
    await mountDeeds();
    const deed = byName("Water the beds");

    await act(async () => {
      await store().toggle(deed);
    });
    await flush();

    const done = db.read(DEED) as string;
    expect(done).toContain('status: "[[done]]"');
    expect(done).toMatch(/^completed: /m);
    expect(byName("Water the beds").data?.status).toBe("[[done]]");

    await act(async () => {
      await store().toggle(byName("Water the beds"));
    });
    await flush();

    const reopened = db.read(DEED) as string;
    expect(reopened).toContain('status: "[[active]]"');
    expect(reopened).not.toContain("completed:");
  });

  it("reopens a someday deed as active, not backlog", async () => {
    await mount({
      [DEED]: DEED_TEXT.replace("[[active]]", "[[someday]]"),
    });

    await act(async () => {
      await store().toggle(byName("Water the beds"));
    });
    await flush();
    expect(db.read(DEED)).toContain('status: "[[done]]"');

    await act(async () => {
      await store().toggle(byName("Water the beds"));
    });
    await flush();

    const reopened = db.read(DEED) as string;
    expect(reopened).toContain('status: "[[active]]"');
    expect(reopened).not.toContain("someday");
    expect(reopened).not.toContain("backlog");
  });

  it("shows the reopened deed as active before the write lands", async () => {
    await mountDeeds();
    await act(async () => {
      await store().toggle(byName("Water the beds"));
    });
    await flush();
    probe.holdWrites();

    await act(async () => {
      void store().toggle(byName("Water the beds"));
    });
    await flush();

    expect(byName("Water the beds").data?.status).toBe("[[active]]");
    expect(byName("Water the beds").data?.completed).toBeUndefined();
    expect(db.read(DEED)).toContain('status: "[[done]]"');

    await release();
    expect(db.read(DEED)).toContain('status: "[[active]]"');
  });

  it("reopens a plain task without giving it a status", async () => {
    await mountDeeds();

    await act(async () => {
      await store().toggle(byName("Call"));
    });
    await flush();
    await act(async () => {
      await store().toggle(byName("Call"));
    });
    await flush();

    const reopened = db.read("Tasks/Call.md") as string;
    expect(reopened).not.toContain("status:");
    expect(reopened).not.toContain("completed:");
  });

  it("keeps the deed kind on an edit and every other property", async () => {
    await mount({
      "Tasks/Call.md": CALL_TEXT,
      "Tasks/Order things.md": CALL_TEXT,
      "Deeds/Water the beds.md": DEED_TEXT,
      "Deeds/Brainstorm.md": REFERENCE_TEXT,
    });
    const deed = byName("Water the beds");

    await act(async () => {
      await store().edit(deed, {
        name: "Water the beds",
        due: "2026-10-28",
        recurrence: null,
        list: null,
        reminders: [],
        alertWeight: "harsh",
        body: "Watered.\n",
      });
    });
    await flush();

    const written = db.read(DEED) as string;
    expect(failures()).toEqual([]);
    expect(written).toContain('kind: "[[deeds]]"');
    expect(written).not.toContain('kind: "[[tasks]]"');
    expect(written).toContain('parent deed: "[[Garden]]"');
    expect(written).toContain('categories:\n  - "[[digital]]"');
    expect(written).toContain('types:\n  - "[[project]]"');
    expect(written).toContain('after:\n  - "[[Order things]]"');
    expect(written).toContain("Watered.");
    expect(byName("Water the beds").data?.status).toBe("[[active]]");
  });
});

describe("the first frame", () => {
  async function mountPeeking(): Promise<void> {
    db = testTaskDb(callSeed(), {
      hooks: probe.hooks,
      openNow: () => ({ db: db.db, clock: db.clock }),
    });
    opened.handle = db;
    await show(newClient());
  }

  const MILK_TEXT = '---\nkind: "[[tasks]]"\ncreated: 2026-10-20\n---\n';

  it("draws the rows the database holds on the first render, with no read", async () => {
    await mountPeeking();

    expect(store().status).toBe("ready");
    expect(store().tasks.map((task) => task.name)).toEqual(["Call"]);
    expect(store().lists).toEqual(["Focus"]);
    expect(probe.loads()).toBe(0);

    await flush();

    expect(store().status).toBe("ready");
    expect(probe.loads()).toBe(0);
  });

  it("reads again after a pull brings rows, and the read replaces the rows", async () => {
    await mountPeeking();
    expect(store().tasks.map((task) => task.name)).toEqual(["Call"]);
    const first = row();

    db.write("Tasks/Milk.md", MILK_TEXT);
    db.write(
      "Tasks/Call.md",
      '---\nkind: "[[tasks]]"\ncreated: 2026-10-20\ndue: 2026-11-02\n---\n\nBody.\n',
    );
    await act(async () => {
      announcePull();
    });
    await flush();

    expect(probe.loads()).toBe(1);
    expect(
      store()
        .tasks.map((task) => task.name)
        .sort(),
    ).toEqual(["Call", "Milk"]);
    expect(row().data?.due).toBe("2026-11-02");
    expect(first.data?.due).toBeUndefined();
  });

  it("reads again after a press runs outside the screen", async () => {
    await mountPeeking();
    expect(row().data?.completed).toBeUndefined();
    const press: Press = {
      taskId: row().id,
      action: { kind: "done" },
      name: "Call",
      key: `${row().id}:done`,
      at: Date.now(),
    };

    await act(async () => {
      await openTaskStore().press(press);
    });
    await flush();

    expect(probe.loads()).toBe(1);
    expect(row().data?.completed).toBeDefined();
    expect(db.read("Tasks/Call.md")).toContain("completed:");
  });

  it("shows a read error and keeps no rows when the database cannot be read", async () => {
    probe.failNextLoad("locked");
    await mount();

    expect(store().status).toBe("error");
    expect(store().readError).toBe("task database: locked");
    expect(store().tasks).toEqual([]);
  });
});
