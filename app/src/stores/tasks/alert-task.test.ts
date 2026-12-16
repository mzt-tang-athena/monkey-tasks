import { beforeEach, describe, expect, it, vi } from "vitest";

type AlertResponse = {
  taskId: string;
  base: number;
  button: string;
  name: string;
};

const state = vi.hoisted(() => ({
  retired: false,
  trace: [] as string[],
  task: null as null | ((arg: { data: unknown }) => Promise<void>),
  response: null as AlertResponse | null,
  delivered: [] as {
    id: string;
    data: {
      taskId: string;
      base: number;
      weight: "quiet";
      buttons: "full";
    };
  }[],
  posted: [] as unknown[],
  pressCalls: 0,
}));

vi.mock("react-native", () => ({ Platform: { OS: "android" } }));
vi.mock("expo-task-manager", () => ({
  defineTask: (
    _name: string,
    task: (arg: { data: unknown }) => Promise<void>,
  ) => {
    state.task = task;
  },
}));
vi.mock("expo-notifications", () => ({
  registerTaskAsync: async () => undefined,
}));
vi.mock("expo-file-system", async () => {
  const { sharedFakeAppFiles } = await import("@/testing/fake-app-files");
  return {
    File: sharedFakeAppFiles.File,
    Paths: { document: sharedFakeAppFiles.document },
  };
});
vi.mock("@/lib/alerts/old-alarm-state", () => ({
  retireOldAlarmState: async () => {
    state.trace.push("reset");
    if (state.retired) {
      return false;
    }
    state.retired = true;
    return true;
  },
}));
vi.mock("@/lib/notifications", () => ({
  readTaskResponse: () => state.response,
  isButtonPayload: () => false,
  postActionFailure: async (input: unknown) => {
    state.posted.push(input);
  },
  clearActionFailureNotice: async () => undefined,
  cancelScheduled: async (_id: string) => {
    state.trace.push("cancel");
  },
  listDeliveredDetailed: async () => state.delivered,
  dismissDelivered: async (ids: string[]) => {
    state.trace.push("dismiss");
    state.delivered = state.delivered.filter((entry) => !ids.includes(entry.id));
  },
  ensureChannels: async () => undefined,
  ensureNotificationPermission: async () => true,
  refreshChannels: async () => undefined,
  scheduleRing: async (ring: { id: string }) => ring.id,
  listScheduledDetailed: async () => [],
  cancelAllScheduled: async () => undefined,
  dismissAllDelivered: async () => undefined,
}));
vi.mock("./open-store", () => ({
  openTaskStore: () => ({
    press: async () => {
      state.pressCalls += 1;
      state.trace.push(`press:${state.trace.includes("reset")}`);
      return null;
    },
  }),
}));
vi.mock("@/lib/breadcrumbs", () => ({
  recordBreadcrumb: () => undefined,
}));
vi.mock("./db-probe", () => ({
  probeTaskDb: async () => undefined,
}));
vi.mock("@/lib/sync/probe", () => ({
  probePressWrite: () => undefined,
}));
vi.mock("@/lib/sync/task-sync", () => ({
  pushAfterPress: async () => undefined,
}));

import { loadActionFailures } from "@/lib/alerts/action-failures";
import { sharedFakeAppFiles } from "@/testing/fake-app-files";
import "./alert-task";

const URI = "content://vault/Tasks/Call%20Mum.md";
const BASE = 1_795_600_000_000;

beforeEach(() => {
  state.retired = false;
  state.trace.length = 0;
  state.response = null;
  state.delivered = [];
  state.posted = [];
  state.pressCalls = 0;
  sharedFakeAppFiles.reset();
});

function pressOldRing(): void {
  state.response = {
    taskId: URI,
    base: BASE,
    button: "done",
    name: "Call Mum",
  };
  state.delivered = [
    {
      id: `alert:${encodeURIComponent(URI)}:${BASE}`,
      data: { taskId: URI, base: BASE, weight: "quiet", buttons: "full" },
    },
  ];
}

describe("a headless press", () => {
  it("runs the reset, then cancels an old ring with no failure or notice", async () => {
    pressOldRing();

    await state.task!({ data: {} });

    expect(state.trace[0]).toBe("reset");
    expect(state.trace).toContain("cancel");
    expect(state.trace).toContain("dismiss");
    expect(state.pressCalls).toBe(0);
    expect(state.posted).toEqual([]);
    expect(loadActionFailures()).toEqual([]);
    expect(state.delivered).toHaveLength(0);
  });

  it("cancels an old ring quietly when the rebuild finished first", async () => {
    pressOldRing();
    state.retired = true;

    await state.task!({ data: {} });

    expect(state.trace[0]).toBe("reset");
    expect(state.trace).toContain("dismiss");
    expect(state.pressCalls).toBe(0);
    expect(state.posted).toEqual([]);
    expect(loadActionFailures()).toEqual([]);
  });
});
