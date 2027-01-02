import "@/testing/reduced-motion";
import * as React from "react";
import * as fc from "fast-check";
import { QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { AlertRing } from "@/lib/alerts/rings";
import { makeQueryClient } from "@/lib/react-query";
import { draftOf } from "@/lib/task-edit";
import {
  MEMORY_ROOT,
  createMemoryVault,
  type MemoryVault,
} from "@/lib/vault/adapters/memory";
import { VaultProvider } from "@/lib/vault/vault-provider";
import { writeCachedRows } from "@/stores/tasks/row-cache";
import { TasksProvider } from "@/stores/tasks/tasks-provider";
import { sharedFakeAppFiles } from "@/testing/fake-app-files";
import { useStoreSnapshot, type StoreSnapshot } from "@/testing/store-snapshot";
import type { TaskItem } from "@/types/task";
import type { DeletedTask } from "./mutations/use-delete-task";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const phone = vi.hoisted(() => ({ rings: new Map<string, AlertRing>(), lastId: 0 }));

vi.mock("./rows", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./rows")>();
  return {
    ...actual,
    pendingId: () => {
      phone.lastId += 1;
      return `${actual.PENDING}${phone.lastId}`;
    },
  };
});

vi.mock("react-native", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-native")>()),
  Platform: { OS: "android", select: () => undefined },
  AppState: { addEventListener: () => ({ remove: () => undefined }) },
}));

vi.mock("expo-file-system", async () => {
  const { sharedFakeAppFiles: files } = await import("@/testing/fake-app-files");
  return { File: files.File, Directory: files.Directory, Paths: { document: files.document } };
});

vi.mock("@/lib/notifications", () => ({
  ensureNotificationPermission: async () => true,
  ensureChannels: async () => undefined,
  refreshChannels: async () => undefined,
  scheduleRing: async (ring: AlertRing) => void phone.rings.set(ring.id, ring),
  cancelScheduled: async (id: string) => void phone.rings.delete(id),
  listScheduledDetailed: async () =>
    [...phone.rings.values()].map((ring) => ({ id: ring.id, data: ring })),
  listDeliveredDetailed: async () => [],
  dismissDelivered: async () => undefined,
  postActionFailure: async () => undefined,
  clearActionFailureNotice: async () => undefined,
}));

const NAMES = ["Bins", "Bread", "Boots"];
const note = (name: string) =>
  `---\nkind: "[[tasks]]"\ncreated: 2026-10-20\ndue: 2099-01-02T09:00\n---\n\nFrom elsewhere: ${name}.\n`;

let vault: MemoryVault;
let store: StoreSnapshot;
let frames: string[][] = [];

function Probe() {
  const snapshot = useStoreSnapshot();
  React.useEffect(() => {
    store = snapshot;
    frames.push(snapshot.tasks.map((task) => `${task.name} at ${pathOf(task.uri)}`));
  });
  return null;
}

async function run(work?: () => unknown): Promise<void> {
  await act(async () => {
    await work?.();
    for (let turn = 0; turn < 6; turn += 1) {
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  });
}

async function start(): Promise<void> {
  cleanup();
  phone.lastId = 0;
  render(
    <QueryClientProvider client={makeQueryClient()}>
      <VaultProvider adapter={vault}>
        <TasksProvider>
          <Probe />
        </TasksProvider>
      </VaultProvider>
    </QueryClientProvider>,
  );
  await run();
}

const pathOf = (uri: string) => uri.slice(MEMORY_ROOT.length + 1);

type Step =
  | { do: "make"; name: string; dated: boolean }
  | { do: "restart" | "refresh" | "undo" }
  | { do: "tick" | "delete" | "drag"; at: number }
  | { do: "rename"; at: number; name: string }
  | { do: "elsewhere"; name: string }
  | { do: "swap"; at: number; edited: boolean };

const at = fc.nat({ max: 5 });
const name = fc.constantFrom(...NAMES);
const step: fc.Arbitrary<Step> = fc.oneof(
  { weight: 4, arbitrary: fc.record({ do: fc.constant("make" as const), name, dated: fc.boolean() }) },
  { weight: 3, arbitrary: fc.constant({ do: "restart" as const }) },
  { weight: 1, arbitrary: fc.constant({ do: "refresh" as const }) },
  { weight: 2, arbitrary: fc.constant({ do: "undo" as const }) },
  { weight: 5, arbitrary: fc.record({ do: fc.constantFrom("tick" as const, "delete" as const, "drag" as const), at }) },
  { weight: 3, arbitrary: fc.record({ do: fc.constant("rename" as const), at, name }) },
  { weight: 1, arbitrary: fc.record({ do: fc.constant("elsewhere" as const), name }) },
  { weight: 2, arbitrary: fc.record({ do: fc.constant("swap" as const), at, edited: fc.boolean() }) },
);

function changedPaths(before: Record<string, string>): string[] {
  const after = vault.hooks.files();
  return [...new Set([...Object.keys(before), ...Object.keys(after)])]
    .filter((path) => before[path] !== after[path])
    .sort();
}

function saveRows(tasks: TaskItem[]): void {
  writeCachedRows({
    root: MEMORY_ROOT,
    tasksDir: store.tasksDir,
    tab: "Today",
    tasks,
    lists: [],
    brokenLists: [],
  });
}

function expectOneRowPerFile(): void {
  const shown = store.tasks.map((task) => [pathOf(task.uri), task.text]).sort();
  expect(shown).toEqual(Object.entries(vault.hooks.files()).sort());
  expect(new Set(store.tasks.map((task) => task.id)).size).toBe(store.tasks.length);
}

async function play(steps: Step[]): Promise<void> {
  sharedFakeAppFiles.reset();
  phone.rings.clear();
  vault = createMemoryVault({ "Tasks/Bins.md": note("Bins") });
  let deleted: DeletedTask | null = null;
  let order = 0;
  let moves = 0;
  await start();
  for (const each of steps) {
    const before = vault.hooks.files();
    const row = "at" in each ? store.tasks[each.at % store.tasks.length] : undefined;
    const aimed = row == null ? null : pathOf(row.uri);
    if ("at" in each && row == null) {
      continue;
    }
    switch (each.do) {
      case "make":
        await run(() =>
          store.capture(
            { name: each.name, ...(each.dated ? { due: "2099-01-02T09:00" } : {}) },
            { kind: "main" },
          ),
        );
        expect(changedPaths(before)).toHaveLength(1);
        break;
      case "restart":
        saveRows(store.tasks.filter((task) => task.data?.due != null));
        deleted = null;
        await start();
        expect(changedPaths(before)).toEqual([]);
        break;
      case "refresh":
        await run(() => store.refresh());
        expect(changedPaths(before)).toEqual([]);
        break;
      case "undo": {
        const gone = deleted as DeletedTask | null;
        if (gone != null) {
          await run(() => store.restore(gone));
          const [made, ...rest] = changedPaths(before);
          expect(rest).toEqual([]);
          expect(before[made]).toBeUndefined();
          expect(vault.hooks.read(made)).toBe(gone.text);
          deleted = null;
        }
        break;
      }
      case "tick":
        await run(() => store.toggle(row!));
        expect(changedPaths(before)).toEqual([aimed]);
        break;
      case "drag":
        order += 1000;
        await run(() => store.reorder([{ task: row!, order }]));
        expect(changedPaths(before)).toEqual([aimed]);
        break;
      case "delete":
        await run(async () => {
          deleted = await store.remove(row!);
        });
        expect(changedPaths(before)).toEqual([aimed]);
        expect(vault.hooks.read(aimed!)).toBeNull();
        break;
      case "rename": {
        await run(() => store.edit(row!, { ...draftOf(row!), name: each.name }));
        const changed = changedPaths(before);
        expect(changed.length === 0 || changed.includes(aimed!)).toBe(true);
        expect(changed.filter((path) => path !== aimed && before[path] != null)).toEqual([]);
        break;
      }
      case "elsewhere":
        vault.hooks.write(`Tasks/${each.name}.md`, note(each.name));
        await run(() => store.refresh());
        break;
      case "swap": {
        moves += 1;
        const text = vault.hooks.read(aimed!)!;
        vault.hooks.write(`Tasks/Moved ${moves}.md`, each.edited ? `${text}Edited there.\n` : text);
        vault.hooks.write(aimed!, note(`taker ${moves}`));
        await run(() => store.refresh());
        const taker = store.tasks.find((task) => pathOf(task.uri) === aimed);
        expect(taker!.id).not.toBe(row!.id);
        const taken = vault.hooks.files();
        await run(() => store.toggle(row!));
        expect(vault.hooks.files()).toEqual(taken);
        break;
      }
    }
    expectOneRowPerFile();
  }
}

const make = (task: string): Step => ({ do: "make", name: task, dated: true });
const restart: Step = { do: "restart" };
const undo: Step = { do: "undo" };

const CASES: Record<string, Step[]> = {
  "ticks the task it names after a restart": [make("Bread"), restart, make("Boots"), { do: "tick", at: 1 }],
  "deletes the task it names after a restart": [make("Bread"), restart, make("Boots"), { do: "delete", at: 1 }],
  "renames the task it names after a restart": [
    make("Bread"),
    restart,
    make("Boots"),
    { do: "rename", at: 1, name: "Bread now" },
  ],
  "drags the task it names after a restart": [make("Bread"), restart, make("Boots"), { do: "drag", at: 1 }],
  "holds through two restarts": [make("Bread"), restart, make("Boots"), restart, make("Bags"), { do: "tick", at: 1 }],
  "brings back a task whose name a rename took": [
    make("Bread"),
    { do: "delete", at: 0 },
    { do: "rename", at: 0, name: "Bins" },
    undo,
    { do: "tick", at: 1 },
  ],
  "brings back a task whose name a new task took": [{ do: "delete", at: 0 }, make("Bins"), undo, { do: "tick", at: 0 }],
  "brings back a task whose name another app took": [
    { do: "delete", at: 0 },
    { do: "elsewhere", name: "Bins" },
    undo,
    { do: "tick", at: 0 },
  ],
};

describe("one row, one file", () => {
  it.each(Object.entries(CASES))("%s", (_name, steps) => play(steps));

  it("starts clean from a list v1.5.1 saved with shared ids and one task's text at another's file", async () => {
    await play([make("Bread"), make("Boots")]);
    const [, bread, boots] = store.tasks;
    const saved = new sharedFakeAppFiles.File(
      sharedFakeAppFiles.document,
      "monkey-tasks-rows.json",
    );
    saved.writeSync(
      JSON.stringify({
        version: 2,
        root: MEMORY_ROOT,
        tasksDir: store.tasksDir,
        tab: "Today",
        tasks: [
          { ...bread, id: "pending://1", uri: boots.uri, fileName: boots.fileName },
          { ...boots, id: "pending://1#2", uri: "pending://1" },
        ],
        lists: [],
        brokenLists: [],
      }),
    );
    frames = [];
    await start();
    expect(frames.flat()).not.toContain("Bread at Tasks/Boots.md");
    expectOneRowPerFile();

    const before = vault.hooks.files();
    await run(() => store.toggle(store.tasks.find((task) => task.name === "Boots")!));
    expect(changedPaths(before)).toEqual(["Tasks/Boots.md"]);
  });

  it("keeps two ids when a new task lands where another app removed a note", async () => {
    await play([]);
    await vault.remove(store.tasks[0].uri);
    await run(() => store.capture({ name: "Bins", due: "2099-01-02T09:00" }, { kind: "main" }));

    expect(new Set(store.tasks.map((task) => task.id)).size).toBe(store.tasks.length);

    await run(() => store.refresh());
    expectOneRowPerFile();
  });

  it("holds for any mix of changes, restarts and reads", async () => {
    await fc.assert(fc.asyncProperty(fc.array(step, { minLength: 1, maxLength: 14 }), play), {
      seed: 20261229,
      numRuns: Number(process.env.RULE_RUNS ?? 40),
    });
  }, 120_000);
});
