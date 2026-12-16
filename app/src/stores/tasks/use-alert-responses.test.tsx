import * as React from "react";
import { act, render } from "@testing-library/react";
import type { QueryClient } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";

type Alert = {
  taskId: string;
  base?: number;
  button?: string;
  name: string;
};

const state = vi.hoisted(() => ({
  retired: false,
  trace: [] as string[],
  listener: null as null | ((alert: Alert) => void),
  take: null as Alert | null,
  posted: [] as unknown[],
  pressCalls: 0,
  opened: [] as string[],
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
  addAlertResponseListener: (listener: (alert: Alert) => void) => {
    state.listener = listener;
    return {
      remove() {
        state.listener = null;
      },
    };
  },
  takeAlertResponse: () => state.take,
  postActionFailure: async (input: unknown) => {
    state.posted.push(input);
  },
  clearActionFailureNotice: async () => undefined,
  cancelScheduled: async () => {
    state.trace.push("cancel");
  },
}));
vi.mock("@/stores/tasks/reminder-sync", () => ({
  inTurn: async <T,>(work: () => Promise<T>) => work(),
  dismissRingNow: async () => {
    state.trace.push("dismiss");
  },
  acknowledgeRingNow: async () => undefined,
  reconcileTask: async () => undefined,
  acknowledgeRing: async () => undefined,
}));
vi.mock("@/stores/tasks/open-store", () => ({
  openTaskStore: () => ({
    press: async () => {
      state.pressCalls += 1;
      state.trace.push(`press:${state.trace.includes("reset")}`);
      return null;
    },
  }),
}));
vi.mock("@/lib/task-route", () => ({
  openTask: (id: string) => {
    state.opened.push(id);
  },
  openLists: () => {
    state.opened.push("lists");
  },
}));
vi.mock("@/lib/alerts/snooze-request", () => ({
  requestSnooze: () => {
    state.trace.push("snooze");
  },
}));
vi.mock("@/lib/breadcrumbs", () => ({
  recordBreadcrumb: () => undefined,
}));

import { loadActionFailures } from "@/lib/alerts/action-failures";
import { sharedFakeAppFiles } from "@/testing/fake-app-files";
import { useAlertResponses } from "./use-alert-responses";

const URI = "content://vault/Tasks/Call%20Mum.md";
const ROW = "0123456789abcdef0123";
const BASE = 1_795_600_000_000;

function Probe({ client }: { client: QueryClient }) {
  useAlertResponses(client);
  return null;
}

async function mount(): Promise<QueryClient> {
  const client = {
    invalidateQueries: async () => {
      state.trace.push("invalidate");
    },
  } as unknown as QueryClient;
  await act(async () => {
    render(<Probe client={client} />);
  });
  return client;
}

async function flush(turns = 10): Promise<void> {
  await act(async () => {
    for (let turn = 0; turn < turns; turn += 1) {
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  });
}

function oldPress(): Alert {
  return {
    taskId: URI,
    base: BASE,
    button: "done",
    name: "Call Mum",
  };
}

beforeEach(() => {
  state.retired = false;
  state.trace.length = 0;
  state.listener = null;
  state.take = null;
  state.posted = [];
  state.pressCalls = 0;
  state.opened.length = 0;
  sharedFakeAppFiles.reset();
});

describe("a foreground listener press", () => {
  it("runs the reset, then cancels an old ring with no failure or notice", async () => {
    await mount();

    await act(async () => {
      state.listener?.(oldPress());
    });
    await flush();

    expect(state.trace[0]).toBe("reset");
    expect(state.trace).toContain("cancel");
    expect(state.trace).toContain("dismiss");
    expect(state.pressCalls).toBe(0);
    expect(state.posted).toEqual([]);
    expect(loadActionFailures()).toEqual([]);
  });

  it("cancels an old ring quietly when the rebuild finished first", async () => {
    state.retired = true;
    await mount();

    await act(async () => {
      state.listener?.(oldPress());
    });
    await flush();

    expect(state.trace[0]).toBe("reset");
    expect(state.trace).toContain("dismiss");
    expect(state.pressCalls).toBe(0);
    expect(state.posted).toEqual([]);
    expect(loadActionFailures()).toEqual([]);
  });
});

describe("a foreground listener Snooze press", () => {
  it("runs the reset, then cancels an old ring and opens no sheet", async () => {
    await mount();

    await act(async () => {
      state.listener?.({ ...oldPress(), button: "snooze" });
    });
    await flush();

    expect(state.trace[0]).toBe("reset");
    expect(state.trace).toContain("cancel");
    expect(state.trace).toContain("dismiss");
    expect(state.trace).not.toContain("snooze");
    expect(state.posted).toEqual([]);
  });

  it("runs the reset, then opens the sheet for a row", async () => {
    await mount();

    await act(async () => {
      state.listener?.({
        taskId: ROW,
        base: BASE,
        button: "snooze",
        name: "Call Mum",
      });
    });
    await flush();

    expect(state.trace).toEqual(["reset", "snooze"]);
  });
});

describe("a foreground listener tap on the notification", () => {
  it("cancels an old ring and opens the lists screen", async () => {
    await mount();

    await act(async () => {
      state.listener?.({ taskId: URI, base: BASE, name: "Call Mum" });
    });
    await flush();

    expect(state.trace[0]).toBe("reset");
    expect(state.trace).toContain("cancel");
    expect(state.trace).toContain("dismiss");
    expect(state.opened).toEqual(["lists"]);
  });

  it("opens the task for a row", async () => {
    await mount();

    await act(async () => {
      state.listener?.({ taskId: ROW, base: BASE, name: "Call Mum" });
    });
    await flush();

    expect(state.opened).toEqual([ROW]);
    expect(state.trace).not.toContain("cancel");
  });
});
