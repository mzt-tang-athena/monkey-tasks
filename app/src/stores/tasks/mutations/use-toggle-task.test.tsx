import * as React from "react";
import { renderHook } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { taskIsDone } from "@monkey-tasks/schemas";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { resetBreadcrumbs, readBreadcrumbs } from "@/lib/breadcrumbs";
import { resetLane } from "@/lib/vault/lane";
import { VAULT_SCOPE } from "@/lib/vault/read-gate";
import { testTaskDb } from "@/testing/task-db";
import type { TaskItem } from "@/types/task";
import { cachedRows, tasksQueryOptions } from "../query";
import { TaskStoreContext } from "../store-context";
import { taskRevision } from "../revision";

vi.mock("react-native", () => ({ Platform: { OS: "android" } }));
vi.mock("expo-file-system", async () => {
  const { sharedFakeAppFiles: files } = await import("@/testing/fake-app-files");
  return { File: files.File, Paths: { document: files.document } };
});
vi.mock("@/lib/notifications", () => ({
  clearActionFailureNotice: async () => undefined,
  postActionFailure: async () => undefined,
}));
vi.mock("../reminder-sync", () => ({
  syncTaskReminders: async () => undefined,
  acknowledgeRingNow: async () => undefined,
  acknowledgeRing: async () => undefined,
  inTurn: <T,>(work: () => Promise<T>) => work(),
  reconcileTask: async () => undefined,
}));

import { useToggleTask } from "./use-toggle-task";

const NOTE = "Tasks/Call Mum.md";
const TEXT =
  '---\nkind: "[[tasks]]"\ncreated: 2026-10-26T09:00\ncompleted: 2026-10-26T10:00\n---\n';

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

function withoutGenerated(text: string | null): string {
  return (text ?? "").replace(/^generated: .*\n/m, "");
}

type Options = {
  latencyMs?: number;
  failWrite?: (count: number) => Error | null;
};

async function setup(
  seed: Record<string, string>,
  options: Options = {},
  name = "Call Mum",
) {
  const log: string[] = [];
  let writes = 0;
  const world = testTaskDb(seed, {
    hooks: {
      delay: () =>
        options.latencyMs == null
          ? Promise.resolve()
          : sleep(options.latencyMs),
      guard: (op) => {
        log.push(op);
        if (op === "create") {
          return;
        }
        if (op !== "write") {
          return;
        }
        writes += 1;
        const error = options.failWrite?.(writes) ?? null;
        if (error != null) {
          throw error;
        }
      },
    },
  });
  const id = world.idOf(name);
  const client = new QueryClient();
  const store = world.store;
  await client.fetchQuery(tasksQueryOptions(store, client));
  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={client}>
      <TaskStoreContext.Provider value={store}>{children}</TaskStoreContext.Provider>
    </QueryClientProvider>
  );
  const toggle = renderHook(() => useToggleTask(), { wrapper }).result;
  const row = (): TaskItem => {
    const found = cachedRows(client).find((item) => item.id === id);
    if (found == null) {
      throw new Error("the row left the cache");
    }
    return found;
  };
  return { world, client, toggle, row, log: () => [...log] };
}

function vaultWith(text = TEXT) {
  return { [NOTE]: text };
}

beforeEach(() => {
  resetLane();
  resetBreadcrumbs();
});

describe("fast taps on a tick", () => {
  it("ten fast taps end with the row and the note in one state", async () => {
    const { world, client, toggle, row } = await setup(vaultWith());
    const tapped = row();

    await Promise.all(Array.from({ length: 10 }, () => toggle.current(tapped)));

    const cached = row();
    const note = world.read(NOTE);
    expect(note).not.toBeNull();
    expect(cached.data).not.toBeNull();
    expect(taskIsDone(cached.data!)).toBe(true);
    expect(note).toContain("completed:");
    expect(cached.rev).toBe(taskRevision(withoutGenerated(note)));
    expect(client.getMutationCache().findAll({ mutationKey: [VAULT_SCOPE, "tick"] }))
      .toHaveLength(10);
  });

  it("ten taps during one write give at most two writes", async () => {
    const { toggle, row, log } = await setup(vaultWith(), { latencyMs: 60 });
    const tapped = row();

    const first = toggle.current(tapped);
    await sleep(15);
    const rest: Promise<void>[] = [];
    for (let tap = 1; tap < 10; tap += 1) {
      if (tap > 1) {
        await sleep(15);
      }
      rest.push(toggle.current(tapped));
    }
    await Promise.all([first, ...rest]);

    const writes = log().filter((op) => op === "write" || op === "create");
    expect(writes.length).toBeGreaterThanOrEqual(1);
    expect(writes.length).toBeLessThanOrEqual(2);
  });

  it("a tick that fails rolls the row back to the file", async () => {
    const open = '---\nkind: "[[tasks]]"\ncreated: 2026-10-26T09:00\n---\n';
    const { world, client, toggle, row } = await setup(vaultWith(open), {
      failWrite: () => new Error("the vault said no"),
    });

    await toggle.current(row());
    await toggle.current(row());
    await vi.waitFor(() => {
      expect(client.isMutating({ mutationKey: [VAULT_SCOPE] })).toBe(0);
      expect(
        readBreadcrumbs().some(
          (crumb) => crumb.kind === "read" && crumb.detail === "re-read after a write",
        ),
      ).toBe(true);
    });

    const note = world.read(NOTE);
    expect(note).not.toBeNull();
    expect(note).not.toContain("completed:");
    await vi.waitFor(() => {
      expect(row().rev).toBe(taskRevision(withoutGenerated(note)));
    });
    const cached = row();
    expect(cached.data?.completed ?? null).toBeNull();
    expect(
      client
        .getMutationCache()
        .findAll({ mutationKey: [VAULT_SCOPE, "tick"] })
        .some((mutation) => mutation.state.status === "error"),
    ).toBe(true);
  });

  it("ten fast taps on a repeat leave one next note", async () => {
    const repeat =
      '---\nkind: "[[tasks]]"\ncreated: 2026-10-26T09:00\n' +
      'due: 2026-10-26T19:00\nrecurrence: FREQ=DAILY\ncompleted: 2026-10-26T10:00\n---\n';
    const { world, toggle, row } = await setup(
      { "Tasks/Supplements.md": repeat },
      { latencyMs: 40 },
      "Supplements",
    );

    const taps: Promise<void>[] = [];
    for (let tap = 0; tap < 10; tap += 1) {
      if (tap > 0) {
        await sleep(15);
      }
      taps.push(toggle.current(row()));
    }
    await Promise.all(taps);

    const files = Object.keys(world.files());
    const next = files.filter((path) => path.startsWith("Tasks/Supplements "));
    expect(next).toHaveLength(1);
    expect(world.read("Tasks/Supplements.md")).toContain("completed:");
  });
});
