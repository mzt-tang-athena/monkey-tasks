import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { load } from "js-yaml";

// A press on a reminder's button runs with no screen. These tests run
// the whole press against the memory vault and a fake alarm list, and
// read the notes back, as the operator would on disk.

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

vi.mock("react-native", () => ({ Platform: { OS: "android" } }));
vi.mock("expo-file-system", async () => {
  const { sharedFakeAppFiles } = await import("@/testing/fake-app-files");
  return {
    Directory: sharedFakeAppFiles.Directory,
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

import { MEMORY_ROOT, createMemoryVault } from "@/lib/vault/adapters/memory";
import {
  sweepPresses,
  pressFileName,
  type Press,
} from "@/lib/alerts/press-file";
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
  resumePresses,
} from "./alert-actions";
import { syncReminders } from "./reminder-sync";
import { taskFromText, toPublicTask } from "./task-notes";
import { createVaultTaskStore } from "./vault-store";

const NOW = new Date(2026, 10, 25, 10, 0, 0);
const TASKS = `${MEMORY_ROOT}/Tasks`;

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

async function until(check: () => boolean): Promise<void> {
  for (let turn = 0; turn < 500; turn += 1) {
    if (check()) {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  throw new Error("the note never reached the expected state");
}

function press(
  name: string,
  action: Press["action"],
  key = `${name}|${action.kind}`,
  folder = "Tasks",
): Press {
  return {
    taskId: `${MEMORY_ROOT}/${folder}/${name}.md`,
    base: when(DUE),
    action,
    name,
    key,
    at: NOW.getTime(),
  };
}

async function arm(
  vault: ReturnType<typeof createMemoryVault>,
  name: string,
  folder = "Tasks",
) {
  const uri = `${MEMORY_ROOT}/${folder}/${name}.md`;
  const task = taskFromText(
    { id: uri, uri, fileName: `${name}.md`, name },
    vault.hooks.read(`${folder}/${name}.md`) ?? "",
  )!;
  await syncReminders([toPublicTask(task)]);
}

function ringIdsOf(name: string, stored: string): string[] {
  return [alertRingId(`${TASKS}/${name}.md`, when(stored))];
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
  sharedFakeAppFiles.reset();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
});

afterEach(() => {
  vi.useRealTimers();
});

describe("Done", () => {
  it("completes the note and clears every ring of the task", async () => {
    const vault = createMemoryVault({ "Tasks/Call Mum.md": plain });
    await arm(vault, "Call Mum");
    expect([...world.os.keys()].sort()).toEqual(
      ringIdsOf("Call Mum", DUE).sort(),
    );

    await performAlertPress(
      createVaultTaskStore(vault),
      press("Call Mum", { kind: "done" }),
    );

    const fields = frontmatter(vault.hooks.read("Tasks/Call Mum.md") ?? "");
    expect(fields.completed).toBe("2026-11-25T10:00:00");
    expect(world.os.size).toBe(0);
    expect(loadActionFailures()).toEqual([]);
  });

  it("dismisses the ring that is in the tray", async () => {
    const vault = createMemoryVault({ "Tasks/Call Mum.md": plain });
    await arm(vault, "Call Mum");
    const [first] = [...world.os.values()];
    world.os.delete(first.id);
    world.delivered.set(first.id, first);

    await performAlertPress(
      createVaultTaskStore(vault),
      press("Call Mum", { kind: "done" }),
    );

    expect(world.dismissed).toContain(first.id);
    expect(world.delivered.size).toBe(0);
  });

  it("acts on a deed the 1.4 app rewrote, and puts its kind back", async () => {
    const deed = plain
      .replace('kind: "[[tasks]]"', 'kind: "[[deeds]]"')
      .replace("due:", 'status: "[[active]]"\ndue:');
    const vault = createMemoryVault({ "Deeds/Call Mum.md": deed });
    await arm(vault, "Call Mum", "Deeds");
    vault.hooks.write(
      "Deeds/Call Mum.md",
      deed.replace('kind: "[[deeds]]"', 'kind: "[[tasks]]"'),
    );

    await performAlertPress(
      createVaultTaskStore(vault),
      press("Call Mum", { kind: "done" }, "deed|done", "Deeds"),
    );

    const fields = frontmatter(vault.hooks.read("Deeds/Call Mum.md") ?? "");
    expect(fields.kind).toBe("[[deeds]]");
    expect(fields.status).toBe("[[done]]");
    expect(fields.completed).toBe("2026-11-25T10:00:00");
  });

  it("makes the next occurrence of a repeating task and arms its alarm", async () => {
    const vault = createMemoryVault({ "Tasks/Stretch.md": daily });
    await arm(vault, "Stretch");

    await performAlertPress(
      createVaultTaskStore(vault),
      press("Stretch", { kind: "done" }),
    );

    const files = Object.keys(vault.hooks.files()).sort();
    expect(files).toEqual(["Tasks/Stretch 2026-11-26.md", "Tasks/Stretch.md"]);
    const next = frontmatter(
      vault.hooks.read("Tasks/Stretch 2026-11-26.md") ?? "",
    );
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
    const vault = createMemoryVault({
      "Tasks/Call Mum.md": plain.replace(
        "due:",
        "completed: 2026-11-25T09:00:00\ndue:",
      ),
    });
    const before = vault.hooks.read("Tasks/Call Mum.md");
    const ring = {
      id: alertRingId(`${TASKS}/Call Mum.md`, when(DUE)),
      data: {
        taskId: `${TASKS}/Call Mum.md`,
        base: when(DUE),
        weight: "harsh" as const,
        buttons: true,
      },
    };
    world.delivered.set(ring.id, ring);

    await performAlertPress(
      createVaultTaskStore(vault),
      press("Call Mum", { kind: "done" }),
    );

    expect(vault.hooks.read("Tasks/Call Mum.md")).toBe(before);
    expect(world.dismissed).toEqual([ring.id]);
  });

  it("acts once when the same press arrives twice", async () => {
    const vault = createMemoryVault({ "Tasks/Stretch.md": daily });
    await arm(vault, "Stretch");
    const same = press("Stretch", { kind: "done" }, "ring-1|done");

    await performAlertPress(createVaultTaskStore(vault), same);
    await performAlertPress(createVaultTaskStore(vault), same);

    expect(Object.keys(vault.hooks.files())).toHaveLength(2);
  });

  it("makes one next occurrence when two presses race", async () => {
    const vault = createMemoryVault({ "Tasks/Stretch.md": daily });
    vault.hooks.setLatency(5);
    await arm(vault, "Stretch");

    await Promise.all([
      performAlertPress(
        createVaultTaskStore(vault),
        press("Stretch", { kind: "done" }, "a|done"),
      ),
      performAlertPress(
        createVaultTaskStore(vault),
        press("Stretch", { kind: "done" }, "b|done"),
      ),
    ]);

    expect(Object.keys(vault.hooks.files())).toHaveLength(2);
  });
});

describe("alarm order", () => {
  it("keeps press order when the first press's notice is slow", async () => {
    const vault = createMemoryVault({
      "Tasks/Call Mum.md": plain,
      "Tasks/Pay Rent.md": plain.replace("Call Mum", "Pay Rent"),
    });
    await arm(vault, "Call Mum");
    await arm(vault, "Pay Rent");
    const noon = "2026-11-25T12:30";
    const later = "2026-11-25T14:30";
    const hold = Promise.withResolvers<void>();
    world.noticeHold = hold.promise;
    world.noticeHoldOn = `${TASKS}/Call Mum.md|reschedule`;
    world.noticeHoldOnce = true;

    // Two Snoozes. The first holds its notice out of the alarm chain,
    // so without the turn queue the second's alarm move runs first.
    const first = performAlertPress(
      createVaultTaskStore(vault),
      press("Call Mum", { kind: "reschedule", target: noon }),
    );
    await until(
      () =>
        frontmatter(vault.hooks.read("Tasks/Call Mum.md") ?? "").due === noon,
    );

    const second = performAlertPress(
      createVaultTaskStore(vault),
      press("Pay Rent", { kind: "reschedule", target: later }, "b|snooze"),
    );
    await until(
      () =>
        frontmatter(vault.hooks.read("Tasks/Pay Rent.md") ?? "").due === later,
    );

    hold.resolve();
    await Promise.all([first, second]);

    expect(world.reconciled).toEqual([
      `${TASKS}/Call Mum.md`,
      `${TASKS}/Pay Rent.md`,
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
  it("reports it after the note landed, and drops the press file", async () => {
    const vault = createMemoryVault({ "Tasks/Call Mum.md": plain });
    await arm(vault, "Call Mum");
    world.reconcileError = new Error("alarm chain broke");

    await expect(
      performAlertPress(
        createVaultTaskStore(vault),
        press("Call Mum", { kind: "done" }, "ring-1|done"),
      ),
    ).resolves.toMatchObject({ after: { id: `${TASKS}/Call Mum.md` } });

    expect(
      frontmatter(vault.hooks.read("Tasks/Call Mum.md") ?? "").completed,
    ).toBe("2026-11-25T10:00:00");
    expect(world.posted).toHaveLength(1);
    expect(world.posted[0]).toMatchObject({
      title: "Done did not save",
      body: "Call Mum: alarm chain broke",
    });
    expect(sweepPresses(NOW.getTime())).toEqual([]);
  });
});

describe("Didn't do", () => {
  it("drops a one-off task with no completed date, and clears its rings", async () => {
    const vault = createMemoryVault({ "Tasks/Call Mum.md": plain });
    await arm(vault, "Call Mum");

    await performAlertPress(
      createVaultTaskStore(vault),
      press("Call Mum", { kind: "drop" }),
    );

    const fields = frontmatter(vault.hooks.read("Tasks/Call Mum.md") ?? "");
    expect(fields.status).toBe("[[dropped]]");
    expect(fields.completed).toBeUndefined();
    expect(Object.keys(vault.hooks.files())).toEqual(["Tasks/Call Mum.md"]);
    expect(world.os.size).toBe(0);
    expect(loadActionFailures()).toEqual([]);
  });

  it("replaces the status of a deed, and keeps its body", async () => {
    const deed = plain
      .replace('kind: "[[tasks]]"', 'kind: "[[deeds]]"')
      .replace("due:", 'status: "[[backlog]]"\ndue:');
    const vault = createMemoryVault({ "Tasks/Call Mum.md": deed });
    await arm(vault, "Call Mum");

    await performAlertPress(
      createVaultTaskStore(vault),
      press("Call Mum", { kind: "drop" }),
    );

    const text = vault.hooks.read("Tasks/Call Mum.md") ?? "";
    expect(frontmatter(text).status).toBe("[[dropped]]");
    expect(text).toContain("Body line.");
  });

  it("skips one occurrence of a repeating task and spawns the next", async () => {
    const vault = createMemoryVault({ "Tasks/Stretch.md": daily });
    await arm(vault, "Stretch");

    await performAlertPress(
      createVaultTaskStore(vault),
      press("Stretch", { kind: "drop" }),
    );

    expect(Object.keys(vault.hooks.files()).sort()).toEqual([
      "Tasks/Stretch 2026-11-26.md",
      "Tasks/Stretch.md",
    ]);
    const skipped = frontmatter(vault.hooks.read("Tasks/Stretch.md") ?? "");
    expect(skipped.status).toBe("[[dropped]]");
    expect(skipped.completed).toBeUndefined();
    const next = frontmatter(
      vault.hooks.read("Tasks/Stretch 2026-11-26.md") ?? "",
    );
    expect(next.due).toBe("2026-11-26T10:30");
    expect(next.status).toBeUndefined();
    expect(next.completed).toBeUndefined();
    const base = when("2026-11-26T10:30");
    expect(world.os.size).toBeGreaterThan(0);
    expect(
      [...world.os.values()].every((entry) => entry.data.base === base),
    ).toBe(true);
  });

  it("does nothing on a note that is already dropped, whatever the press key", async () => {
    const vault = createMemoryVault({ "Tasks/Stretch.md": daily });
    await arm(vault, "Stretch");
    await performAlertPress(
      createVaultTaskStore(vault),
      press("Stretch", { kind: "drop" }, "a|didnt"),
    );
    const after = vault.hooks.files();

    await performAlertPress(
      createVaultTaskStore(vault),
      press("Stretch", { kind: "drop" }, "b|didnt"),
    );
    await performAlertPress(
      createVaultTaskStore(vault),
      press("Stretch", { kind: "done" }, "c|done"),
    );

    expect(vault.hooks.files()).toEqual(after);
  });

  it("gives its claim back after a failed write, so a second press lands", async () => {
    const vault = createMemoryVault({ "Tasks/Call Mum.md": plain });
    await arm(vault, "Call Mum");
    vault.hooks.failNext("write", "Call Mum.md");
    const same = press("Call Mum", { kind: "drop" }, "ring|didnt");

    await performAlertPress(createVaultTaskStore(vault), same);

    expect(vault.hooks.read("Tasks/Call Mum.md")).toBe(plain);
    expect(world.posted[0].title).toBe("Didn't do did not save");
    expect(loadActionFailures()).toMatchObject([
      { name: "Call Mum", action: { kind: "drop" } },
    ]);

    await performAlertPress(createVaultTaskStore(vault), same);

    expect(
      frontmatter(vault.hooks.read("Tasks/Call Mum.md") ?? "").status,
    ).toBe("[[dropped]]");
  });
});

describe("Reschedule", () => {
  const target = "2026-11-25T12:30";

  it("moves the due and the reminder, and the rings move with them", async () => {
    const vault = createMemoryVault({ "Tasks/Call Mum.md": plain });
    await arm(vault, "Call Mum");

    await performAlertPress(
      createVaultTaskStore(vault),
      press("Call Mum", { kind: "reschedule", target }),
    );

    const fields = frontmatter(vault.hooks.read("Tasks/Call Mum.md") ?? "");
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
    const vault = createMemoryVault({ "Tasks/Call Mum.md": plain });
    await arm(vault, "Call Mum");
    const rings = [...world.os.values()];
    const [first, ...rest] = rings;
    world.os.delete(first.id);
    world.delivered.set(first.id, first);

    await performAlertPress(
      createVaultTaskStore(vault),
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
    const vault = createMemoryVault({ "Tasks/Call Mum.md": plain });
    await arm(vault, "Call Mum");
    const [ring] = [...world.os.values()];
    world.os.delete(ring.id);
    world.delivered.set(ring.id, ring);
    const rings = [...world.os.keys()].sort();
    vault.hooks.failNext("write", "Call Mum.md");

    await performAlertPress(
      createVaultTaskStore(vault),
      press("Call Mum", { kind: "done" }),
    );

    expect(vault.hooks.read("Tasks/Call Mum.md")).toBe(plain);
    expect([...world.os.keys()].sort()).toEqual(rings);
    expect(world.dismissed).toEqual([ring.id]);
    expect(world.posted).toHaveLength(1);
    expect(world.posted[0]).toMatchObject({
      title: "Done did not save",
      body: "Call Mum: write failed: Call Mum.md",
      taskId: `${TASKS}/Call Mum.md`,
    });
    expect(loadActionFailures()).toMatchObject([
      { name: "Call Mum", action: { kind: "done" } },
    ]);
  });

  it("keeps the press's time on the failure", async () => {
    const vault = createMemoryVault({ "Tasks/Call Mum.md": plain });
    await arm(vault, "Call Mum");
    vault.hooks.failNext("write", "Call Mum.md");
    const at = new Date(2026, 10, 25, 9, 59, 0).getTime();

    await performAlertPress(createVaultTaskStore(vault), {
      ...press("Call Mum", { kind: "done" }, "ring-1|done"),
      at,
    });

    expect(loadActionFailures()).toMatchObject([{ at }]);
  });

  it("keeps a reschedule's chosen moment for the retry", async () => {
    const vault = createMemoryVault({ "Tasks/Call Mum.md": plain });
    await arm(vault, "Call Mum");
    vault.hooks.failNext("write", "Call Mum.md");
    const target = "2026-11-25T12:30";

    await performAlertPress(
      createVaultTaskStore(vault),
      press("Call Mum", { kind: "reschedule", target }),
    );

    expect(loadActionFailures()).toMatchObject([
      { action: { kind: "reschedule", target } },
    ]);
    expect(world.posted[0].title).toBe("Snooze did not save");
  });

  it("reports a note that is gone", async () => {
    const vault = createMemoryVault({});
    await vault.makeFolder(MEMORY_ROOT, "Tasks");

    await performAlertPress(
      createVaultTaskStore(vault),
      press("Call Mum", { kind: "done" }),
    );

    expect(world.posted[0].body).toBe("Call Mum: the note is gone");
  });

  it("clears the failure when a retry lands", async () => {
    const vault = createMemoryVault({ "Tasks/Call Mum.md": plain });
    await arm(vault, "Call Mum");
    vault.hooks.failNext("write", "Call Mum.md");
    const same = press("Call Mum", { kind: "done" }, "ring-1|done");
    await performAlertPress(createVaultTaskStore(vault), same);
    expect(loadActionFailures()).toHaveLength(1);

    await performAlertPress(createVaultTaskStore(vault), same);

    expect(loadActionFailures()).toEqual([]);
    expect(world.cleared).toHaveLength(1);
    expect(
      frontmatter(vault.hooks.read("Tasks/Call Mum.md") ?? "").completed,
    ).toBe("2026-11-25T10:00:00");
    expect(world.os.size).toBe(0);
  });

  it("drops the press file, so a second press on the same reminder acts", async () => {
    const vault = createMemoryVault({ "Tasks/Call Mum.md": plain });
    vault.hooks.failNext("write", "Call Mum.md");
    const same = press("Call Mum", { kind: "done" }, "ring-1|done");

    await performAlertPress(createVaultTaskStore(vault), same);
    expect(vault.hooks.read("Tasks/Call Mum.md")).toBe(plain);
    expect(sweepPresses(NOW.getTime())).toEqual([]);

    await performAlertPress(createVaultTaskStore(vault), same);

    expect(
      frontmatter(vault.hooks.read("Tasks/Call Mum.md") ?? "").completed,
    ).toBe("2026-11-25T10:00:00");
    expect(world.posted).toHaveLength(1);
    expect(loadActionFailures()).toEqual([]);
  });

  it("still acts once when a delivered press arrives twice and lands", async () => {
    const vault = createMemoryVault({ "Tasks/Stretch.md": daily });
    const same = press("Stretch", { kind: "done" }, "ring-1|done");

    await performAlertPress(createVaultTaskStore(vault), same);
    await performAlertPress(createVaultTaskStore(vault), same);

    expect(Object.keys(vault.hooks.files())).toHaveLength(2);
  });
});

describe("a press file", () => {
  const DONE = "2026-11-25T10:00:00";

  /** Plant the file a kill left, target or temporary, waiting or landed. */
  function plant(
    entry: Press,
    state: "waiting" | "landed" = "waiting",
    temp = false,
  ): void {
    const name = pressFileName(entry.key);
    const kept =
      state === "landed"
        ? { press: entry, state, landedAt: NOW.getTime() }
        : { press: entry, state };
    sharedFakeAppFiles.files.set(
      `file:///documents/${name}${temp ? ".tmp" : ""}`,
      JSON.stringify(kept),
    );
  }

  /** A vault whose write waits for a release, as a slow phone's does. */
  function heldWrite(inner: ReturnType<typeof createMemoryVault>) {
    const gate = Promise.withResolvers<void>();
    return {
      vault: {
        ...inner,
        async write(uri: string, text: string) {
          await gate.promise;
          await inner.write(uri, text);
        },
      },
      release: () => gate.resolve(),
    };
  }

  it("clears the ring before the note write ends", async () => {
    const vault = createMemoryVault({ "Tasks/Call Mum.md": plain });
    await arm(vault, "Call Mum");
    const [ring] = [...world.os.values()];
    world.os.delete(ring.id);
    world.delivered.set(ring.id, ring);
    const held = heldWrite(vault);

    const running = performAlertPress(
      createVaultTaskStore(held.vault),
      press("Call Mum", { kind: "done" }, "ring-1|done"),
    );
    await until(() => world.dismissed.includes(ring.id));

    expect(vault.hooks.read("Tasks/Call Mum.md")).toBe(plain);
    expect(world.delivered.size).toBe(0);

    held.release();
    await running;
    expect(
      frontmatter(vault.hooks.read("Tasks/Call Mum.md") ?? "").completed,
    ).toBe(DONE);
  });

  it("runs one press file once, even when two starts find it", async () => {
    const vault = createMemoryVault({ "Tasks/Stretch.md": daily });
    plant(press("Stretch", { kind: "done" }, "ring-1|done"));

    await resumePresses(createVaultTaskStore(vault));
    await resumePresses(createVaultTaskStore(vault));

    expect(Object.keys(vault.hooks.files()).sort()).toEqual([
      "Tasks/Stretch 2026-11-26.md",
      "Tasks/Stretch.md",
    ]);
    expect(sweepPresses(NOW.getTime())).toEqual([]);
  });

  it("hands every waiting press to the lane in one start", async () => {
    const vault = createMemoryVault({
      "Tasks/Call Mum.md": plain,
      "Tasks/Stretch.md": daily,
    });
    plant(press("Call Mum", { kind: "done" }, "a|done"));
    plant(press("Stretch", { kind: "done" }, "b|done"));

    await resumePresses(createVaultTaskStore(vault));

    expect(Object.keys(vault.hooks.files()).sort()).toEqual([
      "Tasks/Call Mum.md",
      "Tasks/Stretch 2026-11-26.md",
      "Tasks/Stretch.md",
    ]);
    expect(
      frontmatter(vault.hooks.read("Tasks/Call Mum.md") ?? "").completed,
    ).toBe(DONE);
    expect(sweepPresses(NOW.getTime())).toEqual([]);
  });

  it("runs a whole temporary file with no target, and lands it", async () => {
    const vault = createMemoryVault({ "Tasks/Call Mum.md": plain });
    const entry = press("Call Mum", { kind: "done" }, "ring-1|done");
    plant(entry, "waiting", true);

    await resumePresses(createVaultTaskStore(vault));

    expect(
      frontmatter(vault.hooks.read("Tasks/Call Mum.md") ?? "").completed,
    ).toBe(DONE);
    expect(
      sharedFakeAppFiles.files.has(
        `file:///documents/${pressFileName(entry.key)}.tmp`,
      ),
    ).toBe(false);
    expect(sweepPresses(NOW.getTime())).toEqual([]);
  });

  it("drops a torn temporary file and writes nothing", async () => {
    const vault = createMemoryVault({ "Tasks/Call Mum.md": plain });
    const entry = press("Call Mum", { kind: "done" }, "ring-1|done");
    const temp = `file:///documents/${pressFileName(entry.key)}.tmp`;
    sharedFakeAppFiles.files.set(temp, '{"press":');

    await resumePresses(createVaultTaskStore(vault));

    expect(vault.hooks.read("Tasks/Call Mum.md")).toBe(plain);
    expect(sharedFakeAppFiles.files.has(temp)).toBe(false);
  });

  it("does not write a note that already holds the end state", async () => {
    const done = plain.replace("due:", `completed: ${DONE}\ndue:`);
    const vault = createMemoryVault({ "Tasks/Call Mum.md": done });
    plant(press("Call Mum", { kind: "done" }, "ring-1|done"));

    await resumePresses(createVaultTaskStore(vault));

    expect(vault.hooks.read("Tasks/Call Mum.md")).toBe(done);
    expect(sweepPresses(NOW.getTime())).toEqual([]);
  });

  it("arms the next occurrence's alarm when a replay finds the note done", async () => {
    const next = note(
      {
        title: "Stretch",
        due: "2026-11-26T10:30",
        recurrence: "FREQ=DAILY",
        "recurrence previous": '"[[Stretch]]"',
      },
      ["2026-11-26T10:30"],
    );
    const done = daily.replace("due:", `completed: ${DONE}\ndue:`);
    const vault = createMemoryVault({
      "Tasks/Stretch.md": done,
      "Tasks/Stretch 2026-11-26.md": next,
    });
    plant(press("Stretch", { kind: "done" }, "ring-1|done"));

    await resumePresses(createVaultTaskStore(vault));

    expect(vault.hooks.read("Tasks/Stretch.md")).toBe(done);
    expect([...world.os.values()].map((entry) => entry.data.base)).toEqual([
      when("2026-11-26T10:30"),
    ]);
    expect(sweepPresses(NOW.getTime())).toEqual([]);
  });

  it("arms a skipped next occurrence's alarm when a replay finds the note dropped", async () => {
    const next = note(
      {
        title: "Stretch",
        due: "2026-11-26T10:30",
        recurrence: "FREQ=DAILY",
        "recurrence previous": '"[[Stretch]]"',
      },
      ["2026-11-26T10:30"],
    );
    const dropped = daily.replace("due:", 'status: "[[dropped]]"\ndue:');
    const vault = createMemoryVault({
      "Tasks/Stretch.md": dropped,
      "Tasks/Stretch 2026-11-26.md": next,
    });
    plant(press("Stretch", { kind: "drop" }, "ring-1|didnt"));

    await resumePresses(createVaultTaskStore(vault));

    expect(vault.hooks.read("Tasks/Stretch.md")).toBe(dropped);
    expect([...world.os.values()].map((entry) => entry.data.base)).toEqual([
      when("2026-11-26T10:30"),
    ]);
    expect(sweepPresses(NOW.getTime())).toEqual([]);
  });

  it("arms the moved ring when a replay finds the new due on disk", async () => {
    const target = "2026-11-25T12:30";
    const moved = note({ title: "Call Mum", due: target }, [target]);
    const vault = createMemoryVault({ "Tasks/Call Mum.md": moved });
    plant(press("Call Mum", { kind: "reschedule", target }, "ring-1|snooze"));

    await resumePresses(createVaultTaskStore(vault));

    expect(vault.hooks.read("Tasks/Call Mum.md")).toBe(moved);
    expect([...world.os.values()].map((entry) => entry.data.base)).toEqual([
      when(target),
    ]);
    expect(sweepPresses(NOW.getTime())).toEqual([]);
  });

  it("keeps a next note a killed repeat already made", async () => {
    const next = note(
      {
        title: "Stretch",
        due: "2026-11-26T10:30",
        recurrence: "FREQ=DAILY",
        "recurrence previous": '"[[Stretch]]"',
      },
      ["2026-11-26T10:30"],
    );
    const vault = createMemoryVault({
      "Tasks/Stretch.md": daily,
      "Tasks/Stretch 2026-11-26.md": next,
    });
    plant(press("Stretch", { kind: "done" }, "ring-1|done"));

    await resumePresses(createVaultTaskStore(vault));

    expect(Object.keys(vault.hooks.files()).sort()).toEqual([
      "Tasks/Stretch 2026-11-26.md",
      "Tasks/Stretch.md",
    ]);
    expect(
      frontmatter(vault.hooks.read("Tasks/Stretch.md") ?? "").completed,
    ).toBe(DONE);
    expect(vault.hooks.read("Tasks/Stretch 2026-11-26.md")).toBe(next);
    expect(sweepPresses(NOW.getTime())).toEqual([]);
  });

  it("does nothing for a landed file", async () => {
    const vault = createMemoryVault({ "Tasks/Call Mum.md": plain });
    plant(press("Call Mum", { kind: "done" }, "ring-1|done"), "landed");

    await resumePresses(createVaultTaskStore(vault));

    expect(vault.hooks.read("Tasks/Call Mum.md")).toBe(plain);
  });

  it("replays a quest press a day later with the press's own day", async () => {
    const quest = note(
      { title: "Stretch", due: "2026-11-25", recurrence: "FREQ=DAILY" },
      ["2026-11-25T10:30"],
    ).replace('kind: "[[tasks]]"', 'kind: "[[quests]]"');
    const vault = createMemoryVault({ "Tasks/Stretch.md": quest });
    plant(press("Stretch", { kind: "done" }, "ring-1|done"));
    vi.setSystemTime(new Date(2026, 10, 26, 10, 0, 0));

    await resumePresses(createVaultTaskStore(vault));

    expect(Object.keys(vault.hooks.files()).sort()).toEqual([
      "Tasks/Stretch 2026-11-26.md",
      "Tasks/Stretch.md",
    ]);
    expect(
      frontmatter(vault.hooks.read("Tasks/Stretch.md") ?? "").completed,
    ).toBe("2026-11-26T10:00:00");
    expect(sweepPresses(Date.now())).toEqual([]);
  });

  it("writes nothing when a later edit moved the ring", async () => {
    const moved = note({ title: "Call Mum", due: "2026-11-26T10:30" }, [
      "2026-11-26T10:30",
    ]);
    const vault = createMemoryVault({ "Tasks/Call Mum.md": moved });
    plant(press("Call Mum", { kind: "done" }, "ring-1|done"));

    await resumePresses(createVaultTaskStore(vault));

    expect(vault.hooks.read("Tasks/Call Mum.md")).toBe(moved);
    expect(sweepPresses(NOW.getTime())).toEqual([]);
  });
});

describe("clearDoneFailure", () => {
  const uri = `${TASKS}/Call Mum.md`;

  beforeEach(() => {
    recordActionFailure({
      id: `${uri}|done`,
      taskId: uri,
      name: "Call Mum",
      action: { kind: "done" },
      message: "disk full",
      at: 1,
    });
    recordActionFailure({
      id: `${uri}|reschedule`,
      taskId: uri,
      name: "Call Mum",
      action: { kind: "reschedule", target: "2026-11-26T09:00" },
      message: "disk full",
      at: 1,
    });
  });

  it("drops the Done record and its notice, and keeps a Reschedule one", () => {
    clearDoneFailure(uri);

    expect(loadActionFailures().map((entry) => entry.id)).toEqual([
      `${uri}|reschedule`,
    ]);
    expect(world.cleared).toEqual([`${uri}|done`]);
  });

  it("does nothing for another task", () => {
    clearDoneFailure(`${TASKS}/Stretch.md`);

    expect(loadActionFailures()).toHaveLength(2);
    expect(world.cleared).toEqual([]);
  });
});

describe("clearDropFailure", () => {
  const uri = `${TASKS}/Call Mum.md`;

  beforeEach(() => {
    for (const action of [{ kind: "drop" }, { kind: "done" }] as const) {
      recordActionFailure({
        id: `${uri}|${action.kind}`,
        taskId: uri,
        name: "Call Mum",
        action,
        message: "disk full",
        at: 1,
      });
    }
  });

  it("drops the Didn't do record and its notice, and keeps a Done one", () => {
    clearDropFailure(uri);

    expect(loadActionFailures().map((entry) => entry.id)).toEqual([
      `${uri}|done`,
    ]);
    expect(world.cleared).toEqual([`${uri}|drop`]);
  });

  it("does nothing for another task", () => {
    clearDropFailure(`${TASKS}/Stretch.md`);

    expect(loadActionFailures()).toHaveLength(2);
    expect(world.cleared).toEqual([]);
  });
});

describe("pressOf", () => {
  const base = { taskId: "u", name: "Call Mum", key: "k" };

  it("reads the Done button", () => {
    const at = new Date(1795600800000);
    expect(pressOf({ ...base, button: "done", base: 5 }, at)).toEqual({
      taskId: "u",
      base: 5,
      action: { kind: "done" },
      name: "Call Mum",
      key: "k",
      at: at.getTime(),
    });
  });

  it("ignores a tap on the notification and a button this build lacks", () => {
    expect(pressOf(base)).toBeNull();
    expect(pressOf({ ...base, button: "gone" })).toBeNull();
  });
});
