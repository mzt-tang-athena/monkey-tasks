import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { load } from "js-yaml";

// A press on a reminder's button runs with no screen. These tests run
// the whole press against an in-memory task database and a fake alarm
// list, and read the exported notes back, as the operator would see
// them on disk.

type Stored = {
  id: string;
  data: {
    taskId: string;
    base: number;
    weight: "harsh" | "quiet";
    buttons: boolean;
  };
};

const world = vi.hoisted(() => ({
  os: new Map<string, Stored>(),
  delivered: new Map<string, Stored>(),
  cancelled: [] as string[],
  dismissed: [] as string[],
  posted: [] as { id: string; title: string; body: string; taskId: string }[],
  cleared: [] as string[],
  reconcileError: null as Error | null,
  noticeHold: null as Promise<void> | null,
  noticeHoldOn: null as string | null,
  noticeHoldOnce: false,
  reconciled: [] as string[],
  reconcileInFlight: 0,
  mostReconcile: 0,
}));

const oldAlarm = vi.hoisted(() => ({
  calls: 0,
  retired: false,
}));

vi.mock("@/lib/alerts/old-alarm-state", () => ({
  retireOldAlarmState: async () => {
    oldAlarm.calls += 1;
    if (oldAlarm.retired) {
      return false;
    }
    oldAlarm.retired = true;
    return true;
  },
}));

vi.mock("react-native", () => ({ Platform: { OS: "android" } }));
vi.mock("expo-file-system", async () => {
  const { sharedFakeAppFiles } = await import("@/testing/fake-app-files");
  return {
    File: sharedFakeAppFiles.File,
    Paths: { document: sharedFakeAppFiles.document },
  };
});

vi.mock("@/lib/notifications", () => ({
  ensureNotificationPermission: async () => true,
  ensureChannels: async () => undefined,
  scheduleRing: async (ring: {
    id: string;
    taskId: string;
    base: number;
    weight: "harsh" | "quiet";
  }) => {
    world.os.set(ring.id, {
      id: ring.id,
      data: {
        taskId: ring.taskId,
        base: ring.base,
        weight: ring.weight,
        buttons: true,
      },
    });
    return ring.id;
  },
  cancelScheduled: async (id: string) => {
    world.cancelled.push(id);
    world.os.delete(id);
  },
  listScheduledDetailed: async () => [...world.os.values()],
  listDeliveredDetailed: async () => [...world.delivered.values()],
  dismissDelivered: async (ids: string[]) => {
    for (const id of ids) {
      world.dismissed.push(id);
      world.delivered.delete(id);
    }
  },
  postActionFailure: async (input: {
    id: string;
    title: string;
    body: string;
    taskId: string;
  }) => {
    world.posted.push(input);
  },
  clearActionFailureNotice: async (id: string) => {
    if (
      world.noticeHold != null &&
      world.noticeHoldOnce &&
      id === world.noticeHoldOn
    ) {
      world.noticeHoldOnce = false;
      await world.noticeHold;
    }
    world.cleared.push(id);
  },
}));

vi.mock("./reminder-sync", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./reminder-sync")>();
  return {
    ...actual,
    reconcileTask: async (...args: Parameters<typeof actual.reconcileTask>) => {
      world.reconcileInFlight += 1;
      world.mostReconcile = Math.max(
        world.mostReconcile,
        world.reconcileInFlight,
      );
      try {
        if (world.reconcileError != null) {
          throw world.reconcileError;
        }
        // A longer turn widens the window two turns would overlap in.
        await new Promise((resolve) => setTimeout(resolve, 5));
        const applied = await actual.reconcileTask(...args);
        world.reconciled.push(args[1]?.id ?? args[0]?.id ?? "");
        return applied;
      } finally {
        world.reconcileInFlight -= 1;
      }
    },
  };
});

import type { Press } from "@/lib/alerts/actions";
import { alertRingId } from "@/lib/alerts/rings";
import {
  loadActionFailures,
  recordActionFailure,
} from "@/lib/alerts/action-failures";
import { sharedFakeAppFiles } from "@/testing/fake-app-files";
import { parseStoredDate } from "@/utils/dates";
import {
  clearDoneFailure,
  clearDropFailure,
  performAlertPress,
  pressOf,
} from "./alert-actions";
import { ringsAt, syncReminders } from "./reminder-sync";
import { pendingChanges } from "@monkey-tasks/schemas";
import { testTaskDb, type TestTaskDb } from "@/testing/task-db";
import type { DbStoreOptions } from "./db-store";

const NOW = new Date(2026, 10, 25, 10, 0, 0);

function note(fields: Record<string, string>, reminders: string[]): string {
  const lines = Object.entries(fields).map(
    ([key, value]) => `${key}: ${value}`,
  );
  const list = reminders.map((value) => `  - ${value}`);
  return `---\nkind: "[[tasks]]"\ncreated: 2026-11-20\n${lines.join("\n")}\nreminders:\n${list.join("\n")}\n---\nBody line.\n`;
}

function frontmatter(text: string): Record<string, unknown> {
  const match = /^---\n([\s\S]*?)\n---/.exec(text);
  if (!match) {
    throw new Error("no frontmatter block");
  }
  return load(match[1]) as Record<string, unknown>;
}

const DUE = "2026-11-25T10:30";
const plain = note({ title: "Call Mum", due: DUE }, [DUE]);
const daily = note({ title: "Stretch", due: DUE, recurrence: "FREQ=DAILY" }, [
  DUE,
]);

function when(stored: string): number {
  return parseStoredDate(stored)?.date.getTime() ?? Number.NaN;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function until(check: () => boolean): Promise<void> {
  for (let turn = 0; turn < 500; turn += 1) {
    if (check()) {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  throw new Error("the note never reached the expected state");
}

type World = TestTaskDb & {
  failNext(op: "write" | "create" | "remove", fileName: string): void;
};

type MakeOptions = {
  delay?: () => Promise<void>;
  ringsAt?: (task: Parameters<typeof ringsAt>[0], base: number) => boolean;
};

let current: World;

function make(seed: Record<string, string>, options: MakeOptions = {}): World {
  let failing: { op: string; fileName: string } | null = null;
  const storeOptions: Partial<DbStoreOptions> = {
    hooks: {
      delay: options.delay ?? (() => Promise.resolve()),
      guard: (op, fileName) => {
        if (
          failing !== null &&
          failing.op === op &&
          failing.fileName === fileName
        ) {
          failing = null;
          throw new Error(`${op} failed: ${fileName}`);
        }
      },
    },
  };
  if (options.ringsAt != null) {
    storeOptions.ringsAt = options.ringsAt;
  }
  const world = testTaskDb(seed, storeOptions);
  const wrapped = Object.assign(world, {
    failNext(op: "write" | "create" | "remove", fileName: string) {
      failing = { op, fileName };
    },
  });
  current = wrapped;
  return wrapped;
}

function press(
  name: string,
  action: Press["action"],
  taskId = current.idOf(name),
): Press {
  return {
    taskId,
    base: when(DUE),
    action,
    name,
    at: NOW.getTime(),
  };
}

async function arm(db: World) {
  const snapshot = await db.store.load();
  await syncReminders(snapshot.tasks);
}

function ringIdsOf(name: string, stored: string): string[] {
  return [alertRingId(current.idOf(name), when(stored))];
}

beforeEach(() => {
  world.os.clear();
  world.delivered.clear();
  world.cancelled.length = 0;
  world.dismissed.length = 0;
  world.posted.length = 0;
  world.cleared.length = 0;
  world.reconcileError = null;
  world.noticeHold = null;
  world.noticeHoldOn = null;
  world.noticeHoldOnce = false;
  world.reconciled.length = 0;
  world.reconcileInFlight = 0;
  world.mostReconcile = 0;
  oldAlarm.calls = 0;
  oldAlarm.retired = false;
  sharedFakeAppFiles.reset();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
});

afterEach(() => {
  vi.useRealTimers();
});

describe("Done", () => {
  it("completes the note and clears every ring of the task", async () => {
    const db = make({ "Tasks/Call Mum.md": plain });
    await arm(db);
    expect([...world.os.keys()].sort()).toEqual(
      ringIdsOf("Call Mum", DUE).sort(),
    );

    await performAlertPress(db.store, press("Call Mum", { kind: "done" }));

    const fields = frontmatter(db.read("Tasks/Call Mum.md") ?? "");
    expect(fields.completed).toBe("2026-11-25T10:00:00");
    expect(world.os.size).toBe(0);
    expect(loadActionFailures()).toEqual([]);
  });

  it("dismisses the ring that is in the tray", async () => {
    const db = make({ "Tasks/Call Mum.md": plain });
    await arm(db);
    const [first] = [...world.os.values()];
    world.os.delete(first.id);
    world.delivered.set(first.id, first);

    await performAlertPress(db.store, press("Call Mum", { kind: "done" }));

    expect(world.dismissed).toContain(first.id);
    expect(world.delivered.size).toBe(0);
  });

  it("acts on a deed and keeps its kind", async () => {
    const deed = plain
      .replace('kind: "[[tasks]]"', 'kind: "[[deeds]]"')
      .replace("due:", 'status: "[[active]]"\ndue:');
    const db = make({ "Deeds/Call Mum.md": deed });
    await arm(db);

    await performAlertPress(db.store, press("Call Mum", { kind: "done" }));

    const fields = frontmatter(db.read("Deeds/Call Mum.md") ?? "");
    expect(fields.kind).toBe("[[deeds]]");
    expect(fields.status).toBe("[[done]]");
    expect(fields.completed).toBe("2026-11-25T10:00:00");
  });

  it("makes the next occurrence of a repeating task and arms its alarm", async () => {
    const db = make({ "Tasks/Stretch.md": daily });
    await arm(db);

    await performAlertPress(db.store, press("Stretch", { kind: "done" }));

    const files = Object.keys(db.files()).sort();
    expect(files).toEqual(["Tasks/Stretch 2026-11-26.md", "Tasks/Stretch.md"]);
    const next = frontmatter(db.read("Tasks/Stretch 2026-11-26.md") ?? "");
    expect(next.due).toBe("2026-11-26T10:30");
    const base = when("2026-11-26T10:30");
    expect([...world.os.values()].map((entry) => entry.data.base)).toEqual(
      expect.arrayContaining([base]),
    );
    expect(
      [...world.os.values()].every((entry) => entry.data.base === base),
    ).toBe(true);
  });

  it("does nothing on a note that is already done, and still clears the ring", async () => {
    const db = make({
      "Tasks/Call Mum.md": plain.replace(
        "due:",
        "completed: 2026-11-25T09:00:00\ndue:",
      ),
    });
    const before = db.read("Tasks/Call Mum.md");
    const id = db.idOf("Call Mum");
    const ring = {
      id: alertRingId(id, when(DUE)),
      data: {
        taskId: id,
        base: when(DUE),
        weight: "harsh" as const,
        buttons: true,
      },
    };
    world.delivered.set(ring.id, ring);

    await performAlertPress(db.store, press("Call Mum", { kind: "done" }));

    expect(db.read("Tasks/Call Mum.md")).toBe(before);
    expect(world.dismissed).toEqual([ring.id]);
  });

  it("changes nothing when the same press arrives twice", async () => {
    const db = make({ "Tasks/Stretch.md": daily });
    await arm(db);
    const same = press("Stretch", { kind: "done" });

    await performAlertPress(db.store, same);
    const landed = db.files();
    const changes = pendingChanges(db.db).length;
    const scheduled = [...world.os.keys()].sort();
    await performAlertPress(db.store, same);

    expect(db.files()).toEqual(landed);
    expect(pendingChanges(db.db)).toHaveLength(changes);
    expect([...world.os.keys()].sort()).toEqual(scheduled);
  });

  it("makes one next occurrence when two presses race", async () => {
    const db = make({ "Tasks/Stretch.md": daily }, { delay: () => sleep(5) });
    await arm(db);

    await Promise.all([
      performAlertPress(db.store, press("Stretch", { kind: "done" })),
      performAlertPress(db.store, press("Stretch", { kind: "done" })),
    ]);

    expect(Object.keys(db.files())).toHaveLength(2);
  });
});

describe("alarm order", () => {
  it("keeps press order when the first press's notice is slow", async () => {
    const db = make({
      "Tasks/Call Mum.md": plain,
      "Tasks/Pay Rent.md": plain.replace("Call Mum", "Pay Rent"),
    });
    await arm(db);
    const noon = "2026-11-25T12:30";
    const later = "2026-11-25T14:30";
    const hold = Promise.withResolvers<void>();
    world.noticeHold = hold.promise;
    world.noticeHoldOn = `${db.idOf("Call Mum")}|reschedule`;
    world.noticeHoldOnce = true;

    // Two Snoozes. The first holds its notice out of the alarm chain,
    // so without the turn queue the second's alarm move runs first.
    const first = performAlertPress(
      db.store,
      press("Call Mum", { kind: "reschedule", target: noon }),
    );
    await until(
      () => frontmatter(db.read("Tasks/Call Mum.md") ?? "").due === noon,
    );

    const second = performAlertPress(
      db.store,
      press("Pay Rent", { kind: "reschedule", target: later }),
    );
    await until(
      () => frontmatter(db.read("Tasks/Pay Rent.md") ?? "").due === later,
    );

    hold.resolve();
    await Promise.all([first, second]);

    expect(world.reconciled).toEqual([
      db.idOf("Call Mum"),
      db.idOf("Pay Rent"),
    ]);
    expect(world.mostReconcile).toBe(1);
    expect(
      [...world.os.values()]
        .map((entry) => entry.data.base)
        .sort((a, b) => a - b),
    ).toEqual([when(noon), when(later)].sort((a, b) => a - b));
  });
});

describe("a failed alarm move", () => {
  it("reports it after the note landed", async () => {
    const db = make({ "Tasks/Call Mum.md": plain });
    await arm(db);
    world.reconcileError = new Error("alarm chain broke");

    await expect(
      performAlertPress(db.store, press("Call Mum", { kind: "done" })),
    ).resolves.toMatchObject({ after: { id: db.idOf("Call Mum") } });

    expect(frontmatter(db.read("Tasks/Call Mum.md") ?? "").completed).toBe(
      "2026-11-25T10:00:00",
    );
    expect(world.posted).toHaveLength(1);
    expect(world.posted[0]).toMatchObject({
      title: "Done did not save",
      body: "Call Mum: alarm chain broke",
    });
  });
});

describe("Didn't do", () => {
  it("drops a one-off task with no completed date, and clears its rings", async () => {
    const db = make({ "Tasks/Call Mum.md": plain });
    await arm(db);

    await performAlertPress(db.store, press("Call Mum", { kind: "drop" }));

    const fields = frontmatter(db.read("Deeds/Call Mum.md") ?? "");
    expect(fields.status).toBe("[[dropped]]");
    expect(fields.completed).toBeUndefined();
    expect(Object.keys(db.files())).toEqual(["Deeds/Call Mum.md"]);
    expect(world.os.size).toBe(0);
    expect(loadActionFailures()).toEqual([]);
  });

  it("replaces the status of a deed, and keeps its body", async () => {
    const deed = plain
      .replace('kind: "[[tasks]]"', 'kind: "[[deeds]]"')
      .replace("due:", 'status: "[[backlog]]"\ndue:');
    const db = make({ "Deeds/Call Mum.md": deed });
    await arm(db);

    await performAlertPress(db.store, press("Call Mum", { kind: "drop" }));

    const text = db.read("Deeds/Call Mum.md") ?? "";
    expect(frontmatter(text).status).toBe("[[dropped]]");
    expect(text).toContain("Body line.");
  });

  it("skips one occurrence of a repeating task and spawns the next", async () => {
    const db = make({ "Tasks/Stretch.md": daily });
    await arm(db);

    await performAlertPress(db.store, press("Stretch", { kind: "drop" }));

    expect(Object.keys(db.files()).sort()).toEqual([
      "Deeds/Stretch.md",
      "Tasks/Stretch 2026-11-26.md",
    ]);
    const skipped = frontmatter(db.read("Deeds/Stretch.md") ?? "");
    expect(skipped.status).toBe("[[dropped]]");
    expect(skipped.completed).toBeUndefined();
    const next = frontmatter(db.read("Tasks/Stretch 2026-11-26.md") ?? "");
    expect(next.due).toBe("2026-11-26T10:30");
    expect(next.status).toBeUndefined();
    expect(next.completed).toBeUndefined();
    const base = when("2026-11-26T10:30");
    expect(world.os.size).toBeGreaterThan(0);
    expect(
      [...world.os.values()].every((entry) => entry.data.base === base),
    ).toBe(true);
  });

  it("does nothing on a task that is already dropped, and reports nothing", async () => {
    const db = make({ "Tasks/Stretch.md": daily });
    await arm(db);
    await performAlertPress(db.store, press("Stretch", { kind: "drop" }));
    const after = db.files();
    const changes = pendingChanges(db.db).length;

    await performAlertPress(db.store, press("Stretch", { kind: "drop" }));
    await performAlertPress(db.store, press("Stretch", { kind: "done" }));

    expect(db.files()).toEqual(after);
    expect(pendingChanges(db.db)).toHaveLength(changes);
    expect(world.posted).toEqual([]);
    expect(loadActionFailures()).toEqual([]);
  });

  it("acts again after a failed write, so a second press lands", async () => {
    const db = make({ "Tasks/Call Mum.md": plain });
    await arm(db);
    const before = db.read("Tasks/Call Mum.md");
    db.failNext("write", "Call Mum.md");
    const same = press("Call Mum", { kind: "drop" });

    await performAlertPress(db.store, same);

    expect(db.read("Tasks/Call Mum.md")).toBe(before);
    expect(world.posted[0].title).toBe("Didn't do did not save");
    expect(loadActionFailures()).toMatchObject([
      { name: "Call Mum", action: { kind: "drop" } },
    ]);

    await performAlertPress(db.store, same);

    expect(frontmatter(db.read("Deeds/Call Mum.md") ?? "").status).toBe(
      "[[dropped]]",
    );
  });
});

describe("Reschedule", () => {
  const target = "2026-11-25T12:30";

  it("moves the due and the reminder, and the rings move with them", async () => {
    const db = make({ "Tasks/Call Mum.md": plain });
    await arm(db);

    await performAlertPress(
      db.store,
      press("Call Mum", { kind: "reschedule", target }),
    );

    const fields = frontmatter(db.read("Tasks/Call Mum.md") ?? "");
    expect(fields.due).toBe(target);
    expect(fields.reminders).toEqual([target]);
    expect(fields.completed).toBeUndefined();
    expect([...world.os.keys()].sort()).toEqual(
      ringIdsOf("Call Mum", target).sort(),
    );
    expect(
      [...world.os.values()].every((entry) => entry.data.base === when(target)),
    ).toBe(true);
  });

  it("dismisses the ring in the tray and cancels its follow-ups", async () => {
    const db = make({ "Tasks/Call Mum.md": plain });
    await arm(db);
    const rings = [...world.os.values()];
    const [first, ...rest] = rings;
    world.os.delete(first.id);
    world.delivered.set(first.id, first);

    await performAlertPress(
      db.store,
      press("Call Mum", { kind: "reschedule", target }),
    );

    expect(world.dismissed).toContain(first.id);
    for (const entry of rest) {
      expect(world.cancelled).toContain(entry.id);
    }
    expect(world.delivered.size).toBe(0);
  });
});

describe("a failed write", () => {
  it("leaves the note and the schedule, clears the tray, and says so", async () => {
    const db = make({ "Tasks/Call Mum.md": plain });
    await arm(db);
    const before = db.read("Tasks/Call Mum.md");
    const [ring] = [...world.os.values()];
    world.os.delete(ring.id);
    world.delivered.set(ring.id, ring);
    const rings = [...world.os.keys()].sort();
    db.failNext("write", "Call Mum.md");

    await performAlertPress(db.store, press("Call Mum", { kind: "done" }));

    expect(db.read("Tasks/Call Mum.md")).toBe(before);
    expect([...world.os.keys()].sort()).toEqual(rings);
    expect(world.dismissed).toEqual([ring.id]);
    expect(world.posted).toHaveLength(1);
    expect(world.posted[0]).toMatchObject({
      title: "Done did not save",
      body: "Call Mum: write failed: Call Mum.md",
      taskId: db.idOf("Call Mum"),
    });
    expect(loadActionFailures()).toMatchObject([
      { name: "Call Mum", action: { kind: "done" } },
    ]);
  });

  it("keeps the press's time on the failure", async () => {
    const db = make({ "Tasks/Call Mum.md": plain });
    await arm(db);
    db.failNext("write", "Call Mum.md");
    const at = new Date(2026, 10, 25, 9, 59, 0).getTime();

    await performAlertPress(db.store, {
      ...press("Call Mum", { kind: "done" }),
      at,
    });

    expect(loadActionFailures()).toMatchObject([{ at }]);
  });

  it("keeps a reschedule's chosen moment for the retry", async () => {
    const db = make({ "Tasks/Call Mum.md": plain });
    await arm(db);
    db.failNext("write", "Call Mum.md");
    const target = "2026-11-25T12:30";

    await performAlertPress(
      db.store,
      press("Call Mum", { kind: "reschedule", target }),
    );

    expect(loadActionFailures()).toMatchObject([
      { action: { kind: "reschedule", target } },
    ]);
    expect(world.posted[0].title).toBe("Snooze did not save");
  });

  it("reports a note that is gone", async () => {
    const db = make({});

    await performAlertPress(
      db.store,
      press("Call Mum", { kind: "done" }, "0123456789abcdef0123"),
    );

    expect(world.posted[0].body).toBe("Call Mum: the task is gone");
  });

  it("clears the failure when a retry lands", async () => {
    const db = make({ "Tasks/Call Mum.md": plain });
    await arm(db);
    db.failNext("write", "Call Mum.md");
    const same = press("Call Mum", { kind: "done" });
    await performAlertPress(db.store, same);
    expect(loadActionFailures()).toHaveLength(1);

    await performAlertPress(db.store, same);

    expect(loadActionFailures()).toEqual([]);
    expect(world.cleared).toHaveLength(1);
    expect(frontmatter(db.read("Tasks/Call Mum.md") ?? "").completed).toBe(
      "2026-11-25T10:00:00",
    );
    expect(world.os.size).toBe(0);
  });

  it("lets a second press on the same reminder act", async () => {
    const db = make({ "Tasks/Call Mum.md": plain });
    db.failNext("write", "Call Mum.md");
    const before = db.read("Tasks/Call Mum.md");
    const same = press("Call Mum", { kind: "done" });

    await performAlertPress(db.store, same);
    expect(db.read("Tasks/Call Mum.md")).toBe(before);

    await performAlertPress(db.store, same);

    expect(frontmatter(db.read("Tasks/Call Mum.md") ?? "").completed).toBe(
      "2026-11-25T10:00:00",
    );
    expect(world.posted).toHaveLength(1);
    expect(loadActionFailures()).toEqual([]);
  });

  it("still acts once when a delivered press arrives twice and lands", async () => {
    const db = make({ "Tasks/Stretch.md": daily });
    const same = press("Stretch", { kind: "done" });

    await performAlertPress(db.store, same);
    await performAlertPress(db.store, same);

    expect(Object.keys(db.files())).toHaveLength(2);
  });
});

describe("the ring payload", () => {
  it("carries the row id, not a file name", async () => {
    const db = make({ "Tasks/Call Mum.md": plain });
    await arm(db);
    const id = db.idOf("Call Mum");

    expect(id).toMatch(/^[0-9a-f]{20}$/);
    expect([...world.os.values()].map((entry) => entry.data.taskId)).toEqual([
      id,
    ]);
    expect([...world.os.keys()]).toEqual(ringIdsOf("Call Mum", DUE));
  });
});

describe("the order of a press", () => {
  const DONE = "2026-11-25T10:00:00";

  it("keeps the ring in the tray until the write lands", async () => {
    let hold: (() => Promise<void>) | null = null;
    const db = make(
      { "Tasks/Call Mum.md": plain },
      { delay: () => hold?.() ?? Promise.resolve() },
    );
    await arm(db);
    const [ring] = [...world.os.values()];
    world.os.delete(ring.id);
    world.delivered.set(ring.id, ring);
    const gate = Promise.withResolvers<void>();
    hold = () => gate.promise;

    const running = performAlertPress(db.store, press("Call Mum", { kind: "done" }));
    await sleep(20);

    expect(world.delivered.size).toBe(1);
    expect(world.dismissed).toEqual([]);

    hold = null;
    gate.resolve();
    await running;
    expect(frontmatter(db.read("Tasks/Call Mum.md") ?? "").completed).toBe(
      DONE,
    );
    expect(world.dismissed).toEqual([ring.id]);
  });

  it("leaves the ring when a kill lands after the commit, and a replay ends it", async () => {
    const db = make({ "Tasks/Call Mum.md": plain });
    await arm(db);
    const [ring] = [...world.os.values()];
    world.os.delete(ring.id);
    world.delivered.set(ring.id, ring);
    const pressed = press("Call Mum", { kind: "done" });

    await db.store.press(pressed);

    expect(frontmatter(db.read("Tasks/Call Mum.md") ?? "").completed).toBe(
      DONE,
    );
    expect(world.delivered.size).toBe(1);
    const landed = db.files();
    const changes = pendingChanges(db.db).length;

    await performAlertPress(db.store, pressed);

    expect(db.files()).toEqual(landed);
    expect(pendingChanges(db.db)).toHaveLength(changes);
    expect(world.delivered.size).toBe(0);
    expect(world.os.size).toBe(0);
  });

  it("moves the alarms to the rows as they stand after the commit", async () => {
    const db = make({ "Tasks/Call Mum.md": plain });
    await arm(db);
    const id = db.idOf("Call Mum");
    const noon = "2026-11-25T12:30";
    const later = "2026-11-25T14:30";
    const hold = Promise.withResolvers<void>();
    world.noticeHold = hold.promise;
    world.noticeHoldOn = `${id}|reschedule`;
    world.noticeHoldOnce = true;

    const running = performAlertPress(
      db.store,
      press("Call Mum", { kind: "reschedule", target: noon }),
    );
    await until(
      () => frontmatter(db.read("Tasks/Call Mum.md") ?? "").due === noon,
    );
    await db.store.patch(id, { due: later, reminders: [later] });
    hold.resolve();
    await running;

    expect([...world.os.values()].map((entry) => entry.data.base)).toEqual([
      when(later),
    ]);
  });
});

describe("a replayed press", () => {
  const DONE = "2026-11-25T10:00:00";
  const next = (title: string) =>
    note(
      {
        title,
        due: "2026-11-26T10:30",
        recurrence: "FREQ=DAILY",
        "recurrence previous": `"[[${title}]]"`,
      },
      ["2026-11-26T10:30"],
    );

  it("does not write a note that already holds the end state", async () => {
    const done = plain.replace("due:", `completed: ${DONE}\ndue:`);
    const db = make({ "Tasks/Call Mum.md": done });
    const before = db.read("Tasks/Call Mum.md");

    await performAlertPress(db.store, press("Call Mum", { kind: "done" }));

    expect(db.read("Tasks/Call Mum.md")).toBe(before);
  });

  it("arms the next occurrence's alarm when it finds the note done", async () => {
    const done = daily.replace("due:", `completed: ${DONE}\ndue:`);
    const db = make({
      "Tasks/Stretch.md": done,
      "Tasks/Stretch 2026-11-26.md": next("Stretch"),
    });
    const parent = db.read("Tasks/Stretch.md");

    await performAlertPress(db.store, press("Stretch", { kind: "done" }));

    expect(db.read("Tasks/Stretch.md")).toBe(parent);
    expect([...world.os.values()].map((entry) => entry.data.base)).toEqual([
      when("2026-11-26T10:30"),
    ]);
  });

  it("arms a skipped next occurrence's alarm when it finds the note dropped", async () => {
    const dropped = daily.replace("due:", 'status: "[[dropped]]"\ndue:');
    const db = make({
      "Tasks/Stretch.md": dropped,
      "Tasks/Stretch 2026-11-26.md": next("Stretch"),
    });
    const parent = db.read("Tasks/Stretch.md");

    await performAlertPress(db.store, press("Stretch", { kind: "drop" }));

    expect(db.read("Tasks/Stretch.md")).toBe(parent);
    expect([...world.os.values()].map((entry) => entry.data.base)).toEqual([
      when("2026-11-26T10:30"),
    ]);
  });

  it("arms the moved ring when it finds the new due on disk", async () => {
    const target = "2026-11-25T12:30";
    const moved = note({ title: "Call Mum", due: target }, [target]);
    const db = make({ "Tasks/Call Mum.md": moved });
    const before = db.read("Tasks/Call Mum.md");

    await performAlertPress(
      db.store,
      press("Call Mum", { kind: "reschedule", target }),
    );

    expect(db.read("Tasks/Call Mum.md")).toBe(before);
    expect([...world.os.values()].map((entry) => entry.data.base)).toEqual([
      when(target),
    ]);
  });

  it("keeps a next note a killed repeat already made", async () => {
    const db = make({
      "Tasks/Stretch.md": daily,
      "Tasks/Stretch 2026-11-26.md": next("Stretch"),
    });
    const kept = db.read("Tasks/Stretch 2026-11-26.md");

    await performAlertPress(db.store, press("Stretch", { kind: "done" }));

    expect(Object.keys(db.files()).sort()).toEqual([
      "Tasks/Stretch 2026-11-26.md",
      "Tasks/Stretch.md",
    ]);
    expect(frontmatter(db.read("Tasks/Stretch.md") ?? "").completed).toBe(
      DONE,
    );
    expect(db.read("Tasks/Stretch 2026-11-26.md")).toBe(kept);
  });

  it("names the press's own day when a quest press replays a day later", async () => {
    const quest = note(
      { title: "Stretch", due: "2026-11-25", recurrence: "FREQ=DAILY" },
      ["2026-11-25T10:30"],
    ).replace('kind: "[[tasks]]"', 'kind: "[[quests]]"');
    const db = make({ "Tasks/Stretch.md": quest });
    const pressed = press("Stretch", { kind: "done" });
    vi.setSystemTime(new Date(2026, 10, 26, 10, 0, 0));

    await performAlertPress(db.store, pressed);

    expect(Object.keys(db.files()).sort()).toEqual([
      "Tasks/Stretch 2026-11-26.md",
      "Tasks/Stretch.md",
    ]);
    expect(frontmatter(db.read("Tasks/Stretch.md") ?? "").completed).toBe(
      "2026-11-26T10:00:00",
    );
  });

  it("writes nothing when a later edit moved the ring", async () => {
    const moved = note({ title: "Call Mum", due: "2026-11-26T10:30" }, [
      "2026-11-26T10:30",
    ]);
    const db = make(
      { "Tasks/Call Mum.md": moved },
      { ringsAt: (task, base) => ringsAt(task, base) },
    );
    const before = db.read("Tasks/Call Mum.md");

    await performAlertPress(db.store, press("Call Mum", { kind: "done" }));

    expect(db.read("Tasks/Call Mum.md")).toBe(before);
  });
});

describe("clearDoneFailure", () => {
  const id = "task-1";

  beforeEach(() => {
    recordActionFailure({
      id: `${id}|done`,
      taskId: id,
      name: "Call Mum",
      action: { kind: "done" },
      message: "disk full",
      at: 1,
    });
    recordActionFailure({
      id: `${id}|reschedule`,
      taskId: id,
      name: "Call Mum",
      action: { kind: "reschedule", target: "2026-11-26T09:00" },
      message: "disk full",
      at: 1,
    });
  });

  it("drops the Done record and its notice, and keeps a Reschedule one", () => {
    clearDoneFailure(id);

    expect(loadActionFailures().map((entry) => entry.id)).toEqual([
      `${id}|reschedule`,
    ]);
    expect(world.cleared).toEqual([`${id}|done`]);
  });

  it("does nothing for another task", () => {
    clearDoneFailure("task-2");

    expect(loadActionFailures()).toHaveLength(2);
    expect(world.cleared).toEqual([]);
  });
});

describe("clearDropFailure", () => {
  const id = "task-1";

  beforeEach(() => {
    for (const action of [{ kind: "drop" }, { kind: "done" }] as const) {
      recordActionFailure({
        id: `${id}|${action.kind}`,
        taskId: id,
        name: "Call Mum",
        action,
        message: "disk full",
        at: 1,
      });
    }
  });

  it("drops the Didn't do record and its notice, and keeps a Done one", () => {
    clearDropFailure(id);

    expect(loadActionFailures().map((entry) => entry.id)).toEqual([
      `${id}|done`,
    ]);
    expect(world.cleared).toEqual([`${id}|drop`]);
  });

  it("does nothing for another task", () => {
    clearDropFailure("task-2");

    expect(loadActionFailures()).toHaveLength(2);
    expect(world.cleared).toEqual([]);
  });
});

describe("a press from an old note-uri ring", () => {
  const URI = "content://vault/Tasks/Call%20Mum.md";
  const base = when(DUE);
  const ring = {
    id: alertRingId(URI, base),
    data: { taskId: URI, base, weight: "quiet" as const, buttons: true },
  };

  it("cancels the ring and writes no failure or notice", async () => {
    const db = make({ "Tasks/Call Mum.md": plain });
    world.os.set(ring.id, ring);
    world.delivered.set(ring.id, ring);
    oldAlarm.retired = true;

    await expect(
      performAlertPress(db.store, {
        taskId: URI,
        base,
        action: { kind: "done" },
        name: "Call Mum",
        at: NOW.getTime(),
      }),
    ).resolves.toBeNull();

    expect(world.cancelled).toEqual([ring.id]);
    expect(world.dismissed).toEqual([ring.id]);
    expect(loadActionFailures()).toEqual([]);
    expect(world.posted).toEqual([]);
  });
});

describe("pressOf", () => {
  const base = { taskId: "u", name: "Call Mum" };

  it("reads the Done button", () => {
    const at = new Date(1795600800000);
    expect(pressOf({ ...base, button: "done", base: 5 }, at)).toEqual({
      taskId: "u",
      base: 5,
      action: { kind: "done" },
      name: "Call Mum",
      at: at.getTime(),
    });
  });

  it("ignores a tap on the notification and a button this build lacks", () => {
    expect(pressOf(base)).toBeNull();
    expect(pressOf({ ...base, button: "gone" })).toBeNull();
  });
});
