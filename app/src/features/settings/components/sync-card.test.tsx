import * as React from "react";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SyncStatus } from "@/lib/sync/state";

const fake = vi.hoisted(() => {
  const listeners = new Set<() => void>();
  const state = {
    status: {
      configured: false,
      lastSync: null,
      unsent: 0,
      error: null,
      retryAt: null,
    } as SyncStatus,
    config: null as { url: string; token: string } | null,
  };
  return {
    listeners,
    state,
    sync: vi.fn(async () => ({ kind: "ok", sent: 0, received: 0 })),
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
  };
  return {
    taskSync: () => service,
    readyTaskSync: async () => service,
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
  fake.saved.length = 0;
  fake.state.config = null;
  fake.state.status = {
    configured: false,
    lastSync: null,
    unsent: 0,
    error: null,
    retryAt: null,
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
});
