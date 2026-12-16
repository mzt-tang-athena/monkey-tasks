/* eslint-disable react-hooks/globals */
// The Probe pattern: the test reads the provider's hooks through module
// bindings, which is the shape the rule forbids in app code.

// The ticket's row counts, driven through the store a screen uses. A
// tick that finds the next row it already made leaves one row for it,
// and a tap queued on the pending row lands on the survivor.

import * as React from "react";
import {
  QueryClientProvider,
  type QueryClient,
} from "@tanstack/react-query";
import { act, render, type RenderResult } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeQueryClient } from "@/lib/react-query";
import { storeProbe } from "@/testing/store-probe";
import { testTaskDb, type TestTaskDb } from "@/testing/task-db";
import { TasksProvider } from "@/stores/tasks/tasks-provider";
import { useStoreSnapshot, type StoreSnapshot } from "@/testing/store-snapshot";
import type { TaskItem } from "@/types/task";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const WATER = "Tasks/Water.md";
const NEXT_WATER = "Tasks/Water 2026-10-27.md";

const WATER_TEXT =
  '---\nkind: "[[tasks]]"\ncreated: 2026-10-20\ntitle: Water\ndue: 2026-10-20\nrecurrence: FREQ=WEEKLY\n---\n\nBody.\n';
const NEXT_TEXT =
  '---\nkind: "[[tasks]]"\ncreated: 2026-10-26\ntitle: Water\ndue: 2026-10-27\nrecurrence: FREQ=WEEKLY\nreminders:\n  - 2026-10-27T09:00\nrecurrence previous: "[[Water]]"\n---\n\nBody.\n';
const ARTIST = "Dock/Study an artist.md";
const ARTIST_TEXT =
  '---\nkind: "[[series]]"\ncreated: 2026-10-20\ntitle: Study an artist\nmakes: "[[tasks]]"\n---\n\nBody.\n';

type Seed = Record<string, string>;

const probe = storeProbe();
let db: TestTaskDb;
let client: QueryClient | null = null;
let latest: StoreSnapshot | null = null;
let view: RenderResult | null = null;

vi.mock("react-native", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-native")>()),
  Platform: { OS: "android" },
  AppState: {
    addEventListener: () => ({ remove: () => undefined }),
  },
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

vi.mock("@/lib/alerts/acked", () => ({
  loadAcked: () => ({}),
  isAcked: () => false,
  recordAcks: () => undefined,
}));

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

function taskRow(stem: string): TaskItem {
  const id = db.idOf(stem);
  const found = store().tasks.find((task) => task.id === id);
  if (found == null) {
    throw new Error(`${stem} is not in the store`);
  }
  return found;
}

function nextRows(): TaskItem[] {
  return store().tasks.filter(
    (task) => task.data?.["recurrence previous"] === "[[Water]]",
  );
}

function pendingRow(): TaskItem {
  const found = store().tasks.find((task) => task.id.startsWith("pending://"));
  if (found == null) {
    throw new Error("no pending row is up");
  }
  return found;
}

function nextFiles(): string[] {
  return Object.keys(db.files())
    .filter((path) => path.startsWith("Tasks/Water "))
    .sort();
}

async function flush(turns = 6): Promise<void> {
  await act(async () => {
    for (let turn = 0; turn < turns; turn += 1) {
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
    }
  });
}

async function mount(seed: Seed): Promise<void> {
  db = testTaskDb(seed, { hooks: probe.hooks });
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
        <TasksProvider store={probe.wrap(db.store)}>
          <Probe />
        </TasksProvider>
      </QueryClientProvider>,
    );
  });
  await flush();
}

async function release(): Promise<void> {
  await act(async () => {
    probe.release();
  });
  await flush();
}

beforeEach(() => {
  probe.reset();
  latest = null;
  client = null;
  view = null;
});

afterEach(async () => {
  await act(async () => {
    probe.finish();
  });
  await flush();
  await act(async () => {
    view?.unmount();
  });
  view = null;
});

describe("a tick that finds its next row", () => {
  it("leaves one next row when the tick finds the row it already made", async () => {
    await mount({ [WATER]: WATER_TEXT, [NEXT_WATER]: NEXT_TEXT });
    expect(nextRows()).toHaveLength(1);

    await act(async () => {
      await store().toggle(taskRow("Water"));
    });
    await flush(8);

    expect(store().failures).toEqual([]);
    expect(nextRows()).toHaveLength(1);
    expect(nextFiles()).toEqual([NEXT_WATER]);
    expect(db.read(WATER)).toContain("completed:");
  });

  it("leaves one next row after a retry of a failed tick", async () => {
    await mount({ [WATER]: WATER_TEXT });
    probe.failNext("write", "disk full");
    await act(async () => {
      await store().toggle(taskRow("Water"));
    });
    await flush(8);
    expect(store().failures).toHaveLength(1);
    expect(nextRows()).toHaveLength(0);

    const [failure] = store().failures;
    if (failure.kind !== "failure") {
      throw new Error("the tick did not fail");
    }
    failure.retry();
    await flush(10);

    expect(nextRows()).toHaveLength(1);
    expect(nextFiles()).toEqual([NEXT_WATER]);
    expect(db.read(WATER)).toContain("completed:");
    expect(store().failures).toEqual([]);
  });

  it("leaves one next row after a fresh tap follows a failed tick", async () => {
    await mount({ [WATER]: WATER_TEXT });
    probe.failNext("write", "disk full");
    await act(async () => {
      await store().toggle(taskRow("Water"));
    });
    await flush(8);
    expect(nextRows()).toHaveLength(0);

    await act(async () => {
      await store().toggle(taskRow("Water"));
    });
    await flush(10);

    expect(nextRows()).toHaveLength(1);
    expect(nextFiles()).toEqual([NEXT_WATER]);
    expect(db.read(WATER)).toContain("completed:");
  });

  it("keeps one next row after an untick that kept it", async () => {
    await mount({ [WATER]: WATER_TEXT });
    await act(async () => {
      await store().toggle(taskRow("Water"));
    });
    await flush(8);
    db.write(NEXT_WATER, `${NEXT_TEXT}An edit.\n`);

    await act(async () => {
      await store().toggle(taskRow("Water"));
    });
    await flush(8);
    expect(store().failures.filter((entry) => entry.kind === "failure")).toEqual(
      [],
    );
    expect(db.read(NEXT_WATER)).toContain("An edit.");

    await act(async () => {
      await store().toggle(taskRow("Water"));
    });
    await flush(8);

    expect(nextRows()).toHaveLength(1);
    expect(nextFiles()).toEqual([NEXT_WATER]);
    expect(db.read(WATER)).toContain("completed:");
  });

  it("lands a tap queued on the pending row on the surviving row", async () => {
    await mount({ [WATER]: WATER_TEXT, [NEXT_WATER]: NEXT_TEXT });
    expect(nextRows()).toHaveLength(1);

    probe.holdWrites();
    await act(async () => {
      void store().toggle(taskRow("Water"));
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
    expect(nextRows()).toHaveLength(1);
    expect(db.read(NEXT_WATER)).toContain("completed:");
  });
});

describe("an evergreen tick", () => {
  it("shows no due while its write is held, and leaves none", async () => {
    await mount({ [ARTIST]: ARTIST_TEXT });
    probe.holdWrites();
    await act(async () => {
      void store().toggle(taskRow("Study an artist"));
    });
    await flush();

    expect(taskRow("Study an artist").data?.completed).toBeDefined();
    expect(taskRow("Study an artist").data?.due).toBeUndefined();

    await release();
    await flush(8);

    expect(store().failures).toEqual([]);
    expect(taskRow("Study an artist").data?.due).toBeUndefined();
    expect(db.files()["Tasks/Study an artist.md"]).not.toContain("due:");
  });
});

describe("every task write reads the row again", () => {
  const PLAIN =
    '---\nkind: "[[tasks]]"\ncreated: 2026-10-20\ntitle: Call\ndue: 2026-10-20\n---\n\nBody.\n';

  function withEdit(text: string, line: string): string {
    return `${text}${line}`;
  }

  it("keeps an outside edit across an untick", async () => {
    await mount({
      "Tasks/Call.md": PLAIN.replace(
        "---\n\nBody.",
        "completed: 2026-10-26T09:00\n---\n\nBody.",
      ),
    });
    db.write("Tasks/Call.md", withEdit(db.read("Tasks/Call.md") ?? "", "An edit.\n"));

    await act(async () => {
      await store().toggle(taskRow("Call"));
    });
    await flush();

    const text = db.read("Tasks/Call.md") ?? "";
    expect(text).toContain("An edit.\n");
    expect(text).not.toContain("completed:");
    expect(store().failures).toEqual([]);
  });

  it("keeps an outside edit across a field change", async () => {
    await mount({ "Tasks/Call.md": PLAIN });
    db.write("Tasks/Call.md", withEdit(db.read("Tasks/Call.md") ?? "", "An edit.\n"));

    await act(async () => {
      await store().patch(taskRow("Call"), { due: "2026-10-27" });
    });
    await flush();

    const text = db.read("Tasks/Call.md") ?? "";
    expect(text).toContain("An edit.\n");
    expect(text).toContain("due: 2026-10-27");
    expect(store().failures).toEqual([]);
  });

  it("keeps an outside edit across a reorder", async () => {
    await mount({ "Tasks/Call.md": PLAIN });
    db.write("Tasks/Call.md", withEdit(db.read("Tasks/Call.md") ?? "", "An edit.\n"));

    await act(async () => {
      await store().reorder([{ task: taskRow("Call"), order: 1 }]);
    });
    await flush();

    const text = db.read("Tasks/Call.md") ?? "";
    expect(text).toContain("An edit.\n");
    expect(text).toContain("order: 1");
    expect(store().failures).toEqual([]);
  });

  it("keeps an outside edit across a reorder that fails", async () => {
    await mount({
      "Tasks/Call.md": PLAIN,
      "Tasks/Bread.md": PLAIN.replace("Call", "Bread"),
    });
    db.write("Tasks/Call.md", withEdit(db.read("Tasks/Call.md") ?? "", "An edit.\n"));
    probe.failNext("write", "disk full", "Bread.md");

    await act(async () => {
      await store().reorder([
        { task: taskRow("Call"), order: 1 },
        { task: taskRow("Bread"), order: 2 },
      ]);
    });
    await flush();

    const text = db.read("Tasks/Call.md") ?? "";
    expect(text).toContain("An edit.\n");
    expect(text).not.toContain("order:");
    expect(store().failures).toHaveLength(1);
  });
});
