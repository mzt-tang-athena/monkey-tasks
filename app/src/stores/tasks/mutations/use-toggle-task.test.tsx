import * as React from "react";
import { renderHook } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { taskIsDone } from "@monkey-tasks/schemas";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  MEMORY_ROOT,
  createMemoryVault,
  type MemoryVault,
  type MemoryVaultOptions,
} from "@/lib/vault/adapters/memory";
import { resetBreadcrumbs, readBreadcrumbs } from "@/lib/breadcrumbs";
import { resetLane } from "@/lib/vault/lane";
import { VAULT_SCOPE } from "@/lib/vault/read-gate";
import type { VaultReader, VaultWriter } from "@/lib/vault/adapter";
import type { TaskItem } from "@/types/task";
import { cachedRows, tasksQueryOptions } from "../query";
import { TaskStoreContext } from "../store-context";
import { taskRevision } from "../revision";
import { createVaultTaskStore } from "../vault-store";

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

const held = vi.hoisted(() => ({ vault: null as unknown }));
vi.mock("@/lib/vault/vault-provider", () => ({
  useVault: () => ({ adapter: held.vault, root: "memory://vault" }),
}));

import { useToggleTask } from "./use-toggle-task";

const NOTE = "Tasks/Call Mum.md";
const URI = `${MEMORY_ROOT}/${NOTE}`;
const TEXT =
  '---\nkind: "[[tasks]]"\ncreated: 2026-10-26T09:00\ncompleted: 2026-10-26T10:00\n---\n';

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

function counting(vault: MemoryVault): { writer: VaultWriter; log: string[] } {
  const log: string[] = [];
  const writer: VaultWriter = {
    ...vault,
    async write(uri, text) {
      log.push(`write ${uri}`);
      await vault.write(uri, text);
    },
    async create(folderUri, fileName, text) {
      log.push(`create ${fileName}`);
      return vault.create(folderUri, fileName, text);
    },
    async remove(uri) {
      log.push(`remove ${uri}`);
      await vault.remove(uri);
    },
  };
  return { writer, log };
}

async function setup(vault: VaultReader) {
  held.vault = vault;
  const client = new QueryClient();
  const store = createVaultTaskStore(vault, MEMORY_ROOT);
  await client.fetchQuery(tasksQueryOptions(store, MEMORY_ROOT, client));
  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={client}>
      <TaskStoreContext.Provider value={store}>{children}</TaskStoreContext.Provider>
    </QueryClientProvider>
  );
  const toggle = renderHook(() => useToggleTask(), { wrapper }).result;
  const row = (): TaskItem => {
    const found = cachedRows(client, MEMORY_ROOT).find((item) => item.id === URI);
    if (found == null) {
      throw new Error("the row left the cache");
    }
    return found;
  };
  return { client, toggle, row };
}

function vaultWith(options: MemoryVaultOptions = {}): MemoryVault {
  return createMemoryVault({ [NOTE]: TEXT }, options);
}

beforeEach(() => {
  resetLane();
  resetBreadcrumbs();
});

describe("fast taps on a tick", () => {
  it("ten fast taps end with the row and the note in one state", async () => {
    const vault = vaultWith();
    const { client, toggle, row } = await setup(vault);
    const tapped = row();

    await Promise.all(Array.from({ length: 10 }, () => toggle.current(tapped)));

    const cached = row();
    const note = vault.hooks.read(NOTE);
    expect(note).not.toBeNull();
    expect(cached.data).not.toBeNull();
    expect(taskIsDone(cached.data!)).toBe(true);
    expect(note).toContain("completed:");
    expect(cached.rev).toBe(taskRevision(note as string));
    expect(client.getMutationCache().findAll({ mutationKey: [VAULT_SCOPE, "tick"] }))
      .toHaveLength(10);
  });

  it("ten taps during one write give at most two writes", async () => {
    const vault = vaultWith({ latencyMs: 60 });
    const { writer, log } = counting(vault);
    const { toggle, row } = await setup(writer);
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

    const writes = log.filter(
      (line) => line.startsWith("write") || line.startsWith("create"),
    );
    expect(writes.length).toBeGreaterThanOrEqual(1);
    expect(writes.length).toBeLessThanOrEqual(2);
  });

  it("a newer tick that fails rolls the row back to the file", async () => {
    let writes = 0;
    const vault = vaultWith({
      latencyMs: 40,
      fail: (op) =>
        op === "write"
          ? ++writes === 2
            ? new Error("the vault said no")
            : null
          : null,
    });
    const { client, toggle, row } = await setup(vault);
    const tapped = row();

    const taps: Promise<void>[] = [];
    for (let tap = 0; tap < 10; tap += 1) {
      if (tap > 0) {
        await sleep(15);
      }
      taps.push(toggle.current(tapped));
    }
    await Promise.all(taps);
    await vi.waitFor(() => {
      expect(client.isMutating({ mutationKey: [VAULT_SCOPE] })).toBe(0);
      expect(
        readBreadcrumbs().some(
          (crumb) => crumb.kind === "read" && crumb.detail === "re-read after a write",
        ),
      ).toBe(true);
    });

    const note = vault.hooks.read(NOTE);
    expect(note).not.toBeNull();
    expect(note).not.toContain("completed:");
    await vi.waitFor(() => {
      expect(row().rev).toBe(taskRevision(note as string));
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
    const vault = createMemoryVault(
      { "Tasks/Supplements.md": repeat },
      { latencyMs: 40 },
    );
    const { client, toggle } = await setup(vault);
    const rowOf = () =>
      cachedRows(client, MEMORY_ROOT).find((item) =>
        item.id.endsWith("/Tasks/Supplements.md"),
      );

    const taps: Promise<void>[] = [];
    for (let tap = 0; tap < 10; tap += 1) {
      if (tap > 0) {
        await sleep(15);
      }
      const tapped = rowOf();
      if (tapped == null) {
        throw new Error("the row left the cache");
      }
      taps.push(toggle.current(tapped));
    }
    await Promise.all(taps);

    const next = Object.keys(vault.hooks.files()).filter((path) =>
      path.startsWith("Tasks/Supplements "),
    );
    expect(next).toHaveLength(1);
    expect(vault.hooks.read("Tasks/Supplements.md")).toContain("completed:");
  });
});
