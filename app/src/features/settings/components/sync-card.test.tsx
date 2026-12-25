import * as React from "react";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { RowId } from "@mzt-tang-athena/schemas";
import { HELD_BACK_BY_THE_SERVER } from "@/lib/sync/engine";
import type { SyncService } from "@/lib/sync/service";
import type { SyncStatus } from "@/lib/sync/state";
import { createFakeAthena } from "@/testing/fake-athena";
import { createFakePhone, createFakeTime, type FakePhone } from "@/testing/fake-phone";

const fake = vi.hoisted(() => {
  const listeners = new Set<() => void>();
  const state = {
    status: {
      configured: false,
      lastSync: null,
      unsent: 0,
      error: null,
      retryAt: null,
      parked: [],
    } as SyncStatus,
    config: null as { url: string; token: string } | null,
  };
  return {
    listeners,
    state,
    real: null as SyncService | null,
    sync: vi.fn(async () => ({ kind: "ok", sent: 0, received: 0 })),
    settle: vi.fn(async () => ({ kind: "ok", sent: 0, received: 0 })),
    saved: [] as ({ url: string; token: string } | null)[],
  };
});

vi.mock("expo-constants", () => ({
  default: { expoConfig: { version: "1.0.0" } },
}));

vi.mock("@/lib/sync/task-sync", () => {
  const service = {
    status: () => fake.state.status,
    subscribe: (listener: () => void) => {
      fake.listeners.add(listener);
      return () => fake.listeners.delete(listener);
    },
    sync: fake.sync,
    settle: fake.settle,
  };
  return {
    taskSync: () => fake.real ?? service,
    readyTaskSync: async () => fake.real ?? service,
  };
});

vi.mock("@/lib/task-db/open", () => ({
  prepareTaskDb: async () => undefined,
}));

vi.mock("@/lib/sync/config", async (original) => ({
  ...(await original<typeof import("@/lib/sync/config")>()),
  loadSyncConfig: () => fake.state.config,
  saveSyncConfig: (config: { url: string; token: string } | null) => {
    fake.saved.push(config);
    fake.state.config = config;
  },
}));

vi.mock("expo-secure-store", () => ({ getItem: () => null, setItem: () => {} }));

import { ThemeProvider } from "@/theme/theme-provider";
import { SyncCard } from "./sync-card";

const NOW = new Date("2026-12-15T10:00:00.000Z").getTime();

function mount() {
  return render(
    <ThemeProvider>
      <SyncCard />
    </ThemeProvider>,
  );
}

function setStatus(next: Partial<SyncStatus>) {
  act(() => {
    fake.state.status = { ...fake.state.status, ...next };
    for (const listener of fake.listeners) {
      listener();
    }
  });
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  fake.listeners.clear();
  fake.sync.mockClear();
  fake.settle.mockClear();
  fake.real = null;
  fake.saved.length = 0;
  fake.state.config = null;
  fake.state.status = {
    configured: false,
    lastSync: null,
    unsent: 0,
    error: null,
    retryAt: null,
    parked: [],
  };
});

describe("SyncCard", () => {
  it("shows never synced, nothing waiting and no error", () => {
    mount();
    expect(screen.getByTestId("sync-last").textContent).toBe("Never");
    expect(screen.getByTestId("sync-unsent").textContent).toBe("Nothing waiting");
    expect(screen.getByTestId("sync-error").textContent).toBe("None");
  });

  it("follows the status the service announces", () => {
    mount();
    setStatus({
      configured: true,
      lastSync: NOW - 3 * 60_000,
      unsent: 4,
      error: "Cannot reach the server",
    });
    expect(screen.getByTestId("sync-last").textContent).toBe("3 min ago");
    expect(screen.getByTestId("sync-unsent").textContent).toBe("4 changes waiting");
    expect(screen.getByTestId("sync-error").textContent).toBe(
      "Cannot reach the server",
    );
  });

  it("saves a typed server and token, then syncs", async () => {
    mount();
    fireEvent.change(screen.getByLabelText("Server"), {
      target: { value: "10.0.2.2:8791" },
    });
    fireEvent.change(screen.getByLabelText("Token"), {
      target: { value: " abc123 " },
    });
    fireEvent.click(screen.getByLabelText("Save sync settings"));
    expect(fake.saved).toEqual([{ url: "http://10.0.2.2:8791", token: "abc123" }]);
    await vi.waitFor(() => expect(fake.sync).toHaveBeenCalledTimes(1));
  });

  it("refuses a save with no token, and a bad address", () => {
    mount();
    fireEvent.change(screen.getByLabelText("Server"), {
      target: { value: "10.0.2.2:8791" },
    });
    fireEvent.click(screen.getByLabelText("Save sync settings"));
    expect(screen.getByText("Enter the token")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Server"), { target: { value: "no way" } });
    fireEvent.change(screen.getByLabelText("Token"), { target: { value: "abc" } });
    fireEvent.click(screen.getByLabelText("Save sync settings"));
    expect(screen.getByText(/Enter the server address/)).toBeTruthy();
    expect(fake.saved).toEqual([]);
  });

  it("clears the saved server when both fields are empty", () => {
    fake.state.config = { url: "http://athena:8790", token: "secret" };
    mount();
    fireEvent.change(screen.getByLabelText("Server"), { target: { value: "" } });
    fireEvent.change(screen.getByLabelText("Token"), { target: { value: "" } });
    fireEvent.click(screen.getByLabelText("Save sync settings"));
    expect(fake.saved).toEqual([null]);
  });

  it("keeps the token out of plain view", () => {
    fake.state.config = { url: "http://athena:8790", token: "secret" };
    mount();
    expect(screen.getByLabelText("Token").getAttribute("type")).toBe("password");
  });

  it("turns Sync now on only with a saved server", () => {
    mount();
    expect(
      screen.getByLabelText("Sync now").getAttribute("aria-disabled"),
    ).toBe("true");
    setStatus({ configured: true });
    expect(
      screen.getByLabelText("Sync now").getAttribute("aria-disabled"),
    ).not.toBe("true");
  });

  it("lists a held back change with its reason, and its buttons settle it", async () => {
    mount();
    expect(screen.queryByTestId("sync-parked")).toBeNull();
    setStatus({
      configured: true,
      parked: [
        {
          id: 7,
          source: "pull",
          reason: "schema",
          message: "colour: unknown column",
          field: "colour",
          item: "Call Mum",
        },
      ],
    });
    expect(screen.getByText("colour of Call Mum")).toBeTruthy();
    expect(
      screen.getByText("This app cannot read the server's change yet: colour: unknown column"),
    ).toBeTruthy();
    fireEvent.click(screen.getByLabelText("Retry colour of Call Mum"));
    await vi.waitFor(() => expect(fake.settle).toHaveBeenCalledWith(7, "retry"));
    await vi.waitFor(() =>
      expect(
        screen.getByLabelText("Drop colour of Call Mum").getAttribute("aria-disabled"),
      ).not.toBe("true"),
    );
    fireEvent.click(screen.getByLabelText("Drop colour of Call Mum"));
    await vi.waitFor(() => expect(fake.settle).toHaveBeenCalledWith(7, "drop"));
  });

  it("says what Drop does for a pulled change and for a pushed one", () => {
    mount();
    setStatus({
      configured: true,
      parked: [
        { id: 7, source: "pull", reason: "schema", message: "m", field: "due", item: "Call Mum" },
        { id: 8, source: "push", reason: "rule", message: "m", field: "kind", item: "Pay rent" },
      ],
    });
    const hint = (id: string) => screen.getByTestId(id).textContent;
    expect(hint("sync-parked-7-settle")).toBe(
      "Retry reads it again. Drop ignores the server's change, and this phone keeps its value.",
    );
    expect(hint("sync-parked-8-settle")).toBe(
      "Retry sends it again. Drop gives up this phone's change, and the next sync takes the server's value.",
    );
  });
});

describe("SyncCard on the real sync client", () => {
  const TASK = "a1".repeat(10) as RowId;
  const base = { kind: "tasks", name: "Call Mum", created: "2026-12-15" } as const;
  let close: () => void = () => undefined;

  function realPhone(): { phone: FakePhone; athena: ReturnType<typeof createFakeAthena> } {
    const time = createFakeTime();
    const athena = createFakeAthena({ now: () => time.now() });
    const phone = createFakePhone("phone-aaaaaaaa", athena, time);
    fake.real = phone.service;
    fake.state.config = phone.config.value;
    close = () => {
      phone.close();
      athena.close();
    };
    return { phone, athena };
  }

  afterEach(() => {
    close();
    close = () => undefined;
  });

  it("names a server that rejects a change the phone never sent", async () => {
    const { phone, athena } = realPhone();
    phone.write(TASK, base);
    athena.strangers = [
      {
        change: {
          stamp: "1800000000000-0000-desk-bbbbbbbb",
          table: "tasks",
          row: "c3".repeat(10),
          column: "status",
        },
        reason: "rule",
        message: "a deed needs a status",
      },
    ];
    mount();
    fireEvent.click(screen.getByLabelText("Sync now"));
    await vi.waitFor(() =>
      expect(screen.getByTestId("sync-error").textContent).toBe(HELD_BACK_BY_THE_SERVER),
    );
    expect(screen.getByTestId("sync-unsent").textContent).toBe("3 changes waiting");

    athena.strangers = [];
    fireEvent.click(screen.getByLabelText("Sync now"));
    await vi.waitFor(() => expect(screen.getByTestId("sync-error").textContent).toBe("None"));
    expect(screen.getByTestId("sync-unsent").textContent).toBe("Nothing waiting");
  });

  it("drops a change the phone cannot read", async () => {
    const { phone, athena } = realPhone();
    phone.write(TASK, base);
    athena.unreadable = [
      {
        stamp: "1800000000001-0000-desk-bbbbbbbb",
        table: "tasks",
        row: TASK,
        column: "colour",
        value: "red",
        node: "desk-bbbbbbbb",
      },
    ];
    mount();
    fireEvent.click(screen.getByLabelText("Sync now"));
    await vi.waitFor(() => expect(screen.getByText("colour of Call Mum")).toBeTruthy());
    expect(screen.getByTestId("sync-error").textContent).toBe("None");

    fireEvent.click(screen.getByLabelText("Drop colour of Call Mum"));
    await vi.waitFor(() => expect(screen.queryByTestId("sync-parked")).toBeNull());
    expect(phone.service.status().parked).toEqual([]);
  });
});
