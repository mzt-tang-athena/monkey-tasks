import * as React from "react";
import { cleanup, renderHook } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  MEMORY_ROOT,
  createMemoryVault,
  type MemoryVault,
} from "@/lib/vault/adapters/memory";
import type { AlertAction } from "@/lib/alerts/actions";
import { resetLane } from "@/lib/vault/lane";
import { draftOf } from "@/lib/task-edit";
import { endOf } from "@/lib/work-rules";
import { sharedFakeAppFiles } from "@/testing/fake-app-files";
import type { TaskEdit, TaskItem } from "@/types/task";

vi.mock("react-native", () => ({ Platform: { OS: "android" } }));
vi.mock("expo-file-system", async () => {
  const { sharedFakeAppFiles: files } = await import("@/testing/fake-app-files");
  return { File: files.File, Directory: files.Directory, Paths: { document: files.document } };
});
vi.mock("@/lib/notifications", () => ({
  clearActionFailureNotice: async () => undefined,
  postActionFailure: async () => undefined,
}));
vi.mock("./reminder-sync", () => ({
  syncTaskReminders: async () => undefined,
  acknowledgeRingNow: async () => undefined,
  dismissRingNow: async () => undefined,
  inTurn: <T,>(work: () => Promise<T>) => work(),
  reconcileTask: async () => undefined,
  ringsAt: () => true,
}));

const held = vi.hoisted(() => ({ vault: null as unknown }));
vi.mock("@/lib/vault/vault-provider", () => ({
  useVault: () => ({ adapter: held.vault, root: "memory://vault" }),
}));

import { performAlertPress } from "./alert-actions";
import { useClearCompleted } from "./mutations/use-clear-completed";
import { useDeleteTask } from "./mutations/use-delete-task";
import { useRestoreTask } from "./mutations/use-restore-task";
import { useEditTask } from "./mutations/use-edit-task";
import { useTickTask } from "./mutations/use-tick-task";
import { cachedRows, tasksQueryOptions } from "./query";

const PATH = "Tasks/Call.md";
const note = (...lines: string[]) =>
  ["---", ...lines, "created: 2026-10-20T09:00", "due: 2026-11-02", "recurrence: FREQ=WEEKLY", "---", "", "Body.", ""].join("\n");
const KINDS: Record<string, string> = {
  task: note('kind: "[[tasks]]"'),
  "titled task": note('kind: "[[tasks]]"', "title: Call"),
  quest: note('kind: "[[quests]]"'),
  deed: note('kind: "[[deeds]]"', 'status: "[[active]]"'),
};

async function openApp(files: Record<string, string>) {
  const vault = createMemoryVault(files);
  let app = await startApp(vault);
  let pressed = 0;
  const readAgain = () => app.read();
  const rowAt = (path: string) =>
    app.rows().find((row) => row.uri === `${MEMORY_ROOT}/${path}`);
  const source = (): TaskItem => {
    const found = app.rows().find((row) => row.data?.["recurrence previous"] == null);
    if (found == null) {
      throw new Error("the first task left the list");
    }
    return found;
  };
  const following = (previous: TaskItem) =>
    app
      .rows()
      .filter(
        (row) =>
          row.data?.["recurrence previous"] ===
          `[[${previous.fileName.replace(/\.md$/, "")}]]`,
      );
  return {
    vault,
    source,
    following,
    rowAt,
    readAgain,
    rows: () => app.rows(),
    notices: () => app.notices(),
    remove: (row: TaskItem) => app.remove(row),
    restore: (gone: Awaited<ReturnType<typeof app.remove>>) => app.restore(gone),
    clear: (row: TaskItem) => app.clear([row]),
    tick: (row: TaskItem) => app.tick(row, "done"),
    untick: (row: TaskItem) => app.tick(row, "open"),
    async edit(row: TaskItem, change: Partial<TaskEdit>) {
      await app.edit(row, { ...draftOf(row), ...change });
    },
    async press(row: TaskItem, kind: "done" | "drop") {
      const action: AlertAction = { kind };
      pressed += 1;
      await performAlertPress(vault, {
        uri: row.uri,
        action,
        name: row.name,
        key: `press-${pressed}`,
        at: Date.now(),
      });
    },
    async outside(row: TaskItem, change: (text: string) => string) {
      const path = row.uri.slice(MEMORY_ROOT.length + 1);
      vault.hooks.write(path, change(vault.hooks.read(path) ?? ""));
      await readAgain();
    },
    async restart() {
      app = await startApp(vault);
    },
  };
}
type App = Awaited<ReturnType<typeof openApp>>;

async function startApp(vault: MemoryVault) {
  held.vault = vault;
  resetLane();
  const client = new QueryClient();
  const read = () =>
    client.fetchQuery({ ...tasksQueryOptions(vault, MEMORY_ROOT, client), staleTime: 0 });
  await read();
  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  const { result } = renderHook(
    () => ({
      tick: useTickTask(),
      edit: useEditTask(),
      remove: useDeleteTask(),
      restore: useRestoreTask(),
      clear: useClearCompleted(),
    }),
    { wrapper },
  );
  return {
    read,
    rows: () => cachedRows(client, MEMORY_ROOT),
    tick: (row: TaskItem, to: "done" | "open") => result.current.tick(row, to),
    edit: (row: TaskItem, edit: TaskEdit) => result.current.edit(row, edit),
    remove: result.current.remove,
    restore: result.current.restore,
    clear: result.current.clear,
    notices: () =>
      client
        .getMutationCache()
        .getAll()
        .flatMap(({ state }) => {
          const { notice } = (state.data ?? {}) as { notice?: string };
          return notice == null ? [] : [notice];
        }),
  };
}

const EDIT = "An edit.";
const outsideEdits: ((text: string) => string)[] = [
  (text) => `${text}${EDIT}\n`,
  (text) => text.replace("\ndue:", `\nmood: ${EDIT}\ndue:`),
  (text) => text.replace("\ndue:", `\n# ${EDIT}\ndue:`),
  (text) => text.replace("\ndue:", `\nmood:\n  why: ${EDIT}\ndue:`),
];
const changes: Partial<TaskEdit>[] = [
  { list: "Work" },
  { body: "\nOther words.\n" },
  { alertWeight: "harsh" },
  { due: "2026-11-05" },
  { recurrence: "FREQ=DAILY" },
];
const isOpen = (row: TaskItem) => endOf(row) === "open";

type Step =
  | "tick"
  | "press Done"
  | "untick"
  | "drop"
  | "rename"
  | "change"
  | "edit the next"
  | "tick the next"
  | "restart";
type Shape = { end: "open" | "done" | "dropped"; next: "none" | "made" | "edited" | "done" };
const MOVES: Record<Step, (at: Shape) => Shape | null> = {
  tick: ({ end, next }) =>
    end === "done" ? null : { end: "done", next: next === "none" ? "made" : next },
  "press Done": ({ end, next }) =>
    end === "open" ? { end: "done", next: next === "none" ? "made" : next } : null,
  untick: ({ end, next }) =>
    end === "done" ? { end: "open", next: next === "made" ? "none" : next } : null,
  drop: ({ end, next }) =>
    end === "open" ? { end: "dropped", next: next === "none" ? "made" : next } : null,
  rename: (at) => at,
  change: (at) => at,
  "edit the next": ({ end, next }) =>
    next === "made" ? { end, next: "edited" } : null,
  "tick the next": ({ end, next }) =>
    next === "made" || next === "edited" ? { end, next: "done" } : null,
  restart: (at) => at,
};
const STEPS = Object.keys(MOVES) as Step[];

function orders(length: number, at: Shape = { end: "open", next: "none" }, last?: Step): Step[][] {
  if (length === 0) {
    return [[]];
  }
  return STEPS.flatMap((step) => {
    const after = step === last ? null : MOVES[step](at);
    return after == null ? [] : orders(length - 1, after, step).map((rest) => [step, ...rest]);
  });
}

async function take(app: App, step: Step, turn: number, seed: number): Promise<void> {
  const source = app.source();
  const next = app.rows().find((row) => row.data?.["recurrence previous"] != null);
  switch (step) {
    case "tick":
      return app.tick(source);
    case "untick":
      return app.untick(source);
    case "press Done":
      return app.press(source, "done");
    case "drop":
      return app.press(source, "drop");
    case "rename":
      return app.edit(source, { name: `Call ${turn}` });
    case "change":
      return app.edit(source, changes[(turn + seed) % changes.length]);
    case "edit the next":
      return app.outside(next!, outsideEdits[(turn + seed) % outsideEdits.length]);
    case "tick the next":
      return app.tick(next!);
    case "restart":
      return app.restart();
  }
}

const START = new Date(2026, 10, 2, 9, 0, 0);
const pass = (minutes: number) => vi.setSystemTime(Date.now() + minutes * 60_000);

beforeEach(() => {
  sharedFakeAppFiles.reset();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(START);
});

afterEach(() => {
  vi.useRealTimers();
});

describe.each([
  { records: "kept", app: "an app that remembers the notes it made" },
  { records: "lost", app: "an app that did not make the notes" },
])("a repeating task in $app keeps one open note", ({ records }) => {
  const cases = Object.keys(KINDS).flatMap((kind) =>
    orders(4).map((order, seed) => ({ kind, order, seed, steps: order.join(", ") })),
  );

  it.each(cases)("$kind: $steps", async ({ kind, order, seed }) => {
    const app = await openApp({ [PATH]: KINDS[kind] });
    let at: Shape = { end: "open", next: "none" };
    let touched = false;
    let edited = false;
    let unsure = false;
    for (const [turn, step] of order.entries()) {
      pass(61);
      unsure ||= records === "lost" && !/^(tick|press Done|untick|restart)$/.test(step);
      at = MOVES[step](at) ?? at;
      touched ||= step === "edit the next" || step === "tick the next";
      edited ||= step === "edit the next";
      const told = app.notices().length;
      await take(app, step, turn, seed);
      await app.readAgain();
      if (records === "lost" && /^(tick|press|drop)/.test(step)) {
        sharedFakeAppFiles.reset();
      }

      const rows = app.rows();
      const open = rows.filter(isOpen);
      const source = app.source();
      expect(endOf(source)).toBe(at.end);
      expect(rows.some((row) => row.text.includes(EDIT))).toBe(edited);
      const said = app.notices().slice(step === "restart" ? 0 : told);
      if (!edited) {
        expect(said.join()).not.toContain("was edited");
      }
      expect(open.length).toBeGreaterThan(0);
      if (unsure) {
        continue;
      }
      const splits = isOpen(source) && touched;
      expect(open.map((row) => row.fileName)).toHaveLength(splits ? 2 : 1);
      expect(said).toHaveLength(step === "untick" && splits ? 1 : 0);
    }
  });
});

const NEXT = "Tasks/Call 2026-11-09.md";
const DOCK = "Dock/Call.md";

type Life = { path: string; made: Set<string> };
type World = {
  app: App;
  device: "a" | "b";
  stores: Record<"a" | "b", Map<string, string>>;
  first: Life;
  other: Life;
  mine: Set<string>;
  again: string;
};
const uris = (world: World) => new Set(world.app.rows().map(({ uri }) => uri));
const rowOf = (world: World, { path }: Life) => world.app.rowAt(path);
const madeOf = (world: World, life: Life) =>
  world.app.rows().filter(({ uri }) => life.made.has(uri));
const isDone = (row: TaskItem | undefined) => row != null && endOf(row) === "done";
const openMade = (world: World, life: Life) => madeOf(world, life).find(isOpen);

async function moveTo(world: World, device: "a" | "b"): Promise<void> {
  if (world.device === device) {
    return;
  }
  const { files } = sharedFakeAppFiles;
  world.stores[world.device] = new Map(files);
  files.clear();
  world.stores[device].forEach((text, name) => files.set(name, text));
  world.device = device;
  await world.app.restart();
}

async function tickLife(world: World, life: Life): Promise<void> {
  const before = uris(world);
  await world.app.tick(rowOf(world, life)!);
  await world.app.readAgain();
  uris(world).forEach((uri) => before.has(uri) || life.made.add(uri));
}

type Act = {
  device?: "a" | "b";
  can: (world: World) => boolean;
  run: (world: World) => Promise<unknown>;
};
const onLife = (name: "first" | "other", device: "a" | "b"): Record<string, Act> => {
  const label = `${name === "first" ? "" : " the Dock one"}${device === "a" ? "" : " on device B"}`;
  return {
    [`tick${label}`]: {
      device,
      can: (world) => rowOf(world, world[name]) != null && !isDone(rowOf(world, world[name])),
      run: (world) => tickLife(world, world[name]),
    },
    [`untick${label}`]: {
      device,
      can: (world) => isDone(rowOf(world, world[name])),
      run: (world) => world.app.untick(rowOf(world, world[name])!),
    },
  };
};
const goes = (how: (world: World, row: TaskItem) => Promise<unknown>): Act => ({
  can: (world) => isDone(rowOf(world, world.first)),
  run: (world) => how(world, rowOf(world, world.first)!),
});
const ACTS: Record<string, Act> = {
  ...onLife("first", "a"),
  ...onLife("first", "b"),
  ...onLife("other", "a"),
  "delete it": goes(({ app }, row) => app.remove(row)),
  "clear it": goes(({ app }, row) => app.clear(row)),
  "delete it in Obsidian": goes(({ app }, row) => app.vault.remove(row.uri)),
  "add it again": {
    can: (world) => rowOf(world, world.first) == null,
    run: async (world) => {
      const created = `${new Date(Date.now() + 13 * 3_600_000).toISOString().slice(0, 19)}`;
      world.first.made = new Set();
      world.app.vault.hooks.write(PATH, world.again.replace("2026-10-20T09:00", created));
    },
  },
  "copy the next": {
    can: (world) => openMade(world, world.first) != null && world.mine.size === 0,
    run: async (world) => {
      const { uri, text } = openMade(world, world.first)!;
      const copy = `${uri.slice(MEMORY_ROOT.length + 1, -".md".length)} 2.md`;
      world.app.vault.hooks.write(copy, text);
      world.mine.add(`${MEMORY_ROOT}/${copy}`);
    },
  },
  "edit the next": {
    can: (world) => openMade(world, world.first)?.text.includes(EDIT) === false,
    run: async (world) =>
      world.app.outside(openMade(world, world.first)!, (text) => `${text}${EDIT}\n`),
  },
};

const AGAIN = {
  "the same date": KINDS.task,
  "another date and rule": KINDS.task
    .replace("2026-11-02", "2026-11-04")
    .replace("WEEKLY", "DAILY")
    .replace("Body.", "Another body."),
};
type Ends = { first: "open" | "done" | "gone"; other: "open" | "done"; next: boolean };
function endsAfter(ends: Ends, act: string): Ends | null {
  const { first, other, next } = ends;
  switch (act.replace(" on device B", "")) {
    case "tick":
      return first === "open" ? { ...ends, first: "done", next: true } : null;
    case "untick":
      return first === "done" ? { ...ends, first: "open" } : null;
    case "tick the Dock one":
      return other === "open" ? { ...ends, other: "done" } : null;
    case "untick the Dock one":
      return other === "done" ? { ...ends, other: "open" } : null;
    case "add it again":
      return first === "gone" ? { ...ends, first: "open", next: false } : null;
    case "copy the next":
    case "edit the next":
      return next ? ends : null;
    default:
      return first === "done" ? { ...ends, first: "gone" } : null;
  }
}
function sequences(
  length: number,
  ends: Ends = { first: "open", other: "open", next: false },
): string[][] {
  if (length === 0) {
    return [[]];
  }
  return Object.keys(ACTS).flatMap((act) => {
    const after = endsAfter(ends, act);
    return after == null ? [] : sequences(length - 1, after).map((rest) => [act, ...rest]);
  });
}

async function openWorld(again: string): Promise<World> {
  return {
    app: await openApp({ [PATH]: KINDS.task, [DOCK]: KINDS.task }),
    device: "a",
    stores: { a: new Map(), b: new Map() },
    first: { path: PATH, made: new Set() },
    other: { path: DOCK, made: new Set() },
    mine: new Set(),
    again,
  };
}

async function check(world: World, act: string): Promise<boolean> {
  const { can, run, device } = ACTS[act];
  if (!can(world)) {
    return false;
  }
  pass(31);
  if (device != null) {
    await moveTo(world, device);
  }
  const before = world.app.rows();
  const told = world.app.notices().length;
  await run(world);
  await world.app.readAgain();
  const after = uris(world);
  const gone = before.filter(({ uri }) => !after.has(uri));
  const life = act.includes("Dock") ? world.other : world.first;
  if (act.startsWith("tick")) {
    expect(gone).toEqual([]);
    expect(openMade(world, life)).toBeDefined();
  }
  if (act.startsWith("untick")) {
    expect(gone.length).toBeLessThanOrEqual(1);
    for (const { uri, text } of gone) {
      expect(life.made).toContain(uri);
      expect(world.mine).not.toContain(uri);
      expect(text).not.toContain(EDIT);
    }
    const left = madeOf(world, life).filter(isOpen);
    const notices = world.app.notices().slice(told);
    const isPlain = ({ text, fileName }: TaskItem) =>
      !text.includes(EDIT) && !/ \d\.md$/.test(fileName);
    if (world.mine.size === 0) {
      expect(left.filter(isPlain)).toEqual([]);
      expect(notices).toHaveLength(left.length === 0 ? 0 : 1);
    } else {
      expect(notices.length).toBeGreaterThanOrEqual(left.length === 0 ? 0 : 1);
    }
  }
  return true;
}

describe("two tasks named Call, on two devices", () => {
  const cases = Object.keys(AGAIN).flatMap((again) =>
    sequences(5)
      .filter((order) => again === "the same date" || order.includes("add it again"))
      .map((order) => ({ again: again as keyof typeof AGAIN, order, name: order.join(", ") })),
  );

  afterEach(cleanup);

  it.each(cases)("added again with $again: $name", async ({ again, order }) => {
    const world = await openWorld(AGAIN[again]);
    for (const act of order) {
      if (!(await check(world, act))) {
        return;
      }
    }
  });
});

const texts = (app: App) => app.vault.hooks.files();
const openPaths = (app: App) =>
  app
    .rows()
    .filter(isOpen)
    .map(({ uri }) => uri.slice(MEMORY_ROOT.length + 1))
    .sort();
const renameFile = async (app: App, from: string, to: string, link?: string) => {
  const text = app.vault.hooks.read(from) ?? "";
  await app.vault.remove(`${MEMORY_ROOT}/${from}`);
  app.vault.hooks.write(to, text);
  if (link != null) {
    const next = app.vault.hooks.read(NEXT) ?? "";
    app.vault.hooks.write(NEXT, next.replace("[[Call]]", link));
  }
  await app.readAgain();
};
const ticked = async (kind = "task") => {
  const app = await openApp({ [PATH]: KINDS[kind] });
  await app.tick(app.source());
  return app;
};

const onDeviceB = async (app: App, work: () => Promise<unknown>) => {
  const { files } = sharedFakeAppFiles;
  const deviceA = new Map(files);
  files.clear();
  await app.restart();
  await work();
  files.clear();
  deviceA.forEach((text, name) => files.set(name, text));
  await app.restart();
};
const forgetRecords = () => sharedFakeAppFiles.reset();

describe("a note that only shares a name", () => {
  const second = AGAIN["another date and rule"].replace("2026-10-20T09:00", "2026-11-02T12:00");
  const leave = {
    "clears it": (app: App) => app.clear(app.rowAt(PATH)!),
    "deletes it": (app: App) => app.remove(app.rowAt(PATH)!),
    "deletes it in Obsidian": (app: App) => app.vault.remove(`${MEMORY_ROOT}/${PATH}`),
  };

  it.each(
    Object.keys(leave).flatMap((how) =>
      ["with its records", "with none"].map((records) => ({ how: how as keyof typeof leave, records })),
    ),
  )("is not the next note of a new Call, once the user $how, $records", async ({ how, records }) => {
    const app = await ticked();
    pass(60);
    await leave[how](app);
    if (records === "with none") {
      forgetRecords();
    }
    app.vault.hooks.write(PATH, second);
    await app.readAgain();
    pass(180);
    await app.tick(app.rowAt(PATH)!);

    expect(openPaths(app)).toEqual(["Tasks/Call 2026-11-05.md", NEXT]);
    await app.untick(app.rowAt(PATH)!);
    expect(openPaths(app)).toEqual([NEXT, PATH]);
    expect(app.notices()).toEqual([]);
  });

  it("is not the next note of a Call in another folder", async () => {
    const app = await openApp({ [PATH]: KINDS.task, [DOCK]: KINDS.task });
    await app.tick(app.rowAt(PATH)!);
    await app.tick(app.rowAt(DOCK)!);
    expect(openPaths(app)).toHaveLength(2);
    await app.untick(app.rowAt(DOCK)!);

    expect(openPaths(app)).toEqual([DOCK, NEXT]);
    expect(app.notices()).toEqual([]);
  });

  it("says nothing on, and leaves the file name to, a plain Call in another folder", async () => {
    const plain = KINDS.task.replace(/recurrence:.*\n/, "");
    const app = await openApp({ [PATH]: KINDS.task, [DOCK]: plain });
    await app.tick(app.rowAt(PATH)!);
    await app.tick(app.rowAt(DOCK)!);
    await app.untick(app.rowAt(DOCK)!);
    await app.edit(app.rowAt(DOCK)!, { name: "Ring" });

    expect(app.notices()).toEqual([]);
    expect(app.rowAt("Dock/Ring.md")).toBeDefined();
  });

  it("is not the next note when its link names a Call in another folder", async () => {
    const app = await ticked();
    await app.outside(app.rowAt(NEXT)!, (text) => text.replace("[[Call]]", "[[Dock/Call]]"));
    await app.untick(app.source());

    expect(openPaths(app)).toEqual([NEXT, PATH]);
  });
});

describe("an untick with no record of the next note", () => {
  const stamped = async (change: (text: string) => string) => {
    const app = await ticked();
    forgetRecords();
    await app.outside(app.rowAt(NEXT)!, change);
    await app.untick(app.source());
    return app;
  };
  const created = (stamp: string) => (text: string) => text.replace(/created: .*/, `created: ${stamp}`);

  it.each(["2026-11-02T09:00:00", "2026-11-02T09:00:59", "2026-11-02T09:01:00"])(
    "removes a note that the tick stamped at %s",
    async (stamp) => {
      const app = await stamped(created(stamp));

      expect(openPaths(app)).toEqual([PATH]);
      expect(app.notices()).toEqual([]);
    },
  );

  it.each(["2026-11-02T08:59:59", "2026-11-02T09:01:01", "2026-11-02", "2026-11-03T09:00:00"])(
    "keeps a note stamped at %s, and says it may be the next one",
    async (stamp) => {
      const app = await stamped(created(stamp));

      expect(openPaths(app)).toEqual([NEXT, PATH]);
      expect(app.notices()).toEqual([
        "Call 2026-11-09.md may be the next occurrence, so both notes stay",
      ]);
    },
  );

  it("keeps a note when neither stamp has a time", async () => {
    const app = await ticked();
    forgetRecords();
    await app.outside(app.source(), (text) => text.replace(/completed: .*/, "completed: 2026-11-02"));
    await app.outside(app.rowAt(NEXT)!, created("2026-11-02"));
    await app.untick(app.source());

    expect(openPaths(app)).toEqual([NEXT, PATH]);
  });

  it("keeps both of two notes that could be the one", async () => {
    const app = await ticked();
    forgetRecords();
    app.vault.hooks.write("Tasks/Call copy.md", app.vault.hooks.read(NEXT) ?? "");
    await app.readAgain();
    await app.untick(app.source());

    expect(openPaths(app)).toEqual([NEXT, "Tasks/Call copy.md", PATH].sort());
    expect(app.notices()).toEqual(["2 notes may be the next occurrence, so they all stay"]);
  });
});

describe("a tick of an older task that takes a used name", () => {
  const older = KINDS.task.replace("2026-10-20T09:00", "2026-10-19T09:00");
  const swap = async (records: "kept" | "lost", text: string) => {
    const app = await ticked();
    if (records === "lost") {
      forgetRecords();
    }
    app.vault.hooks.write(PATH, text);
    await app.readAgain();
    pass(60);
    await app.tick(app.rowAt(PATH)!);
    return app;
  };

  it("makes its own note when the record gives the open one to another task", async () => {
    expect(openPaths(await swap("kept", older))).toHaveLength(2);
  });

  it("makes its own note when the open one holds other text", async () => {
    const app = await swap("lost", older.replace("Body.", "Another body."));

    expect(openPaths(app)).toHaveLength(2);
  });
});

describe("the records on this device", () => {
  const records = () =>
    [...sharedFakeAppFiles.files.keys()].filter((name) => name.includes("monkey-tasks-made-"));

  it.each<[string, (app: App) => Promise<unknown>]>([
    ["an untick takes the next note back", (app) => app.untick(app.source())],
    ["a delete of the task", (app) => app.remove(app.source())],
    ["a delete of the next note", (app) => app.remove(app.rowAt(NEXT)!)],
    ["Clear completed", (app) => app.clear(app.source())],
    [
      "a new file name for the next note",
      async (app) => {
        await app.outside(app.rowAt(NEXT)!, (text) => text.replace(/title: .*\n/, ""));
        await app.edit(app.rowAt(NEXT)!, { name: "Ring" });
        expect(app.rowAt("Tasks/Ring.md")).toBeDefined();
      },
    ],
  ])("go with %s", async (_, act) => {
    const app = await ticked();
    expect(records()).toHaveLength(1);
    await act(app);

    expect(records()).toEqual([]);
  });

  it("come back for a next note that an untick kept, so the next tick makes no other", async () => {
    const app = await ticked();
    forgetRecords();
    await app.outside(app.rowAt(NEXT)!, (text) => `${text}${EDIT}\n`);
    await app.untick(app.source());
    expect(app.notices()).toEqual([
      "the next occurrence may have been edited, so both notes stay",
    ]);
    pass(60);
    await app.tick(app.source());

    expect(openPaths(app)).toEqual([NEXT]);
  });
});

describe("a second device", () => {
  it("unticks and ticks again, and the first one still takes the new note back", async () => {
    const app = await ticked();
    await onDeviceB(app, async () => {
      pass(10);
      await app.untick(app.source());
      pass(30);
      await app.tick(app.source());
    });
    pass(10);
    await app.untick(app.source());

    expect(openPaths(app)).toEqual([PATH]);
    expect(app.notices()).toEqual([]);
  });
});

describe("a rename of a task that a next note names", () => {
  it.each(["done", "dropped"])("in the app keeps the file of a %s one, so the link holds", async (end) => {
    const app = await openApp({ [PATH]: KINDS.task });
    await app.press(app.source(), end === "done" ? "done" : "drop");
    await app.readAgain();
    await app.edit(app.source(), { name: "Call Dad" });

    expect(Object.keys(texts(app)).sort()).toEqual([NEXT, PATH]);
    expect(app.source().name).toBe("Call Dad");
  });

  it("in the app still renames the file of a task with no next note", async () => {
    const app = await openApp({ [PATH]: KINDS.task });
    await app.edit(app.source(), { name: "Call Dad" });

    expect(Object.keys(texts(app))).toEqual(["Tasks/Call Dad.md"]);
  });

  it.each(["[[Call Dad]]", "[[Call Dad|Call]]", "[[Tasks/Call Dad]]", "[[Tasks/Call Dad.md|Call]]"])(
    "in Obsidian that turns the link into %s still finds the next note",
    async (link) => {
      const app = await ticked();
      await renameFile(app, PATH, "Tasks/Call Dad.md", link);
      await app.untick(app.source());

      expect(openPaths(app)).toEqual(["Tasks/Call Dad.md"]);
      expect(app.notices()).toEqual([]);
    },
  );

  it("elsewhere that leaves the link behind keeps both notes and says so", async () => {
    const app = await ticked();
    await renameFile(app, PATH, "Tasks/Call Dad.md");
    await app.untick(app.source());

    expect(openPaths(app)).toEqual([NEXT, "Tasks/Call Dad.md"]);
    expect(app.notices()).toEqual([
      "Call 2026-11-09.md may be the next occurrence, so both notes stay",
    ]);
  });

  it("says nothing about another repeat whose own link is broken", async () => {
    const other = KINDS.task.replace("due:", 'recurrence previous: "[[Bins]]"\ndue:');
    const app = await openApp({ [PATH]: KINDS.task, "Tasks/Bins 2026-11-09.md": other });
    const call = () => app.rowAt(PATH)!;
    await app.tick(call());
    await app.vault.remove(`${MEMORY_ROOT}/${NEXT}`);
    await app.readAgain();
    await app.untick(call());

    expect(app.notices()).toEqual([]);
  });
});

describe("an untick", () => {
  it("keeps a next note that a person gave another file name, and says so", async () => {
    const app = await ticked();
    await renameFile(app, NEXT, "Tasks/Call next week.md");
    await app.untick(app.source());

    expect(openPaths(app)).toEqual([PATH, "Tasks/Call next week.md"].sort());
    expect(app.notices()).toEqual([
      "Call next week.md may be the next occurrence, so both notes stay",
    ]);
  });

  it("removes a next note that only took a place in the list", async () => {
    const app = await ticked();
    await app.outside(app.following(app.source())[0], (text) => text.replace("\ndue:", "\norder: 4\ndue:"));
    await app.untick(app.source());

    expect(openPaths(app)).toEqual([PATH]);
  });

  it("removes a next quest that was ticked and unticked on a later day", async () => {
    const app = await ticked("quest");
    const next = () => app.following(app.source())[0];
    await app.tick(next());
    await app.untick(next());
    await app.untick(app.source());

    expect(openPaths(app)).toEqual([PATH]);
    expect(app.notices()).toEqual([]);
  });

  it("keeps the next note of a task that no longer repeats, and says so", async () => {
    const app = await ticked();
    await app.edit(app.source(), { recurrence: null });
    await app.untick(app.source());

    expect(openPaths(app)).toEqual([NEXT, PATH]);
    expect(app.notices()).toEqual(["this task no longer repeats, so the next occurrence stays"]);
  });

  it("says when the next note is already done", async () => {
    const app = await ticked();
    await app.tick(app.following(app.source())[0]);
    await app.untick(app.source());

    expect(app.notices()).toEqual(["the next occurrence is already done, so it stays"]);
  });

  it("does not list the folder for a task that never repeated", async () => {
    const app = await openApp({ [PATH]: KINDS.task.replace(/recurrence:.*\n/, "") });
    await app.tick(app.source());
    const list = vi.spyOn(app.vault, "list");
    await app.untick(app.source());

    expect(list).not.toHaveBeenCalled();
    expect(openPaths(app)).toEqual([PATH]);
  });

  it("keeps a next note that changes while the app looks for it", async () => {
    const app = await ticked();
    const { read } = app.vault;
    let reads = 0;
    app.vault.read = async (uri) => {
      const text = await read(uri);
      if (uri.endsWith(NEXT)) {
        reads += 1;
        if (reads === 1) {
          app.vault.hooks.write(NEXT, `${text}${EDIT}\n`);
        }
      }
      return text;
    };
    await app.untick(app.source());

    expect(app.vault.hooks.read(NEXT)).toContain(EDIT);
    expect(app.notices()).toEqual(["the next occurrence was edited, so both notes stay"]);
  });

  it("keeps a copy that a person made, once the note it made was edited", async () => {
    const app = await ticked();
    app.vault.hooks.write("Tasks/Call copy.md", app.vault.hooks.read(NEXT) ?? "");
    await app.outside(app.rowAt(NEXT)!, (text) => `${text}${EDIT}\n`);
    await app.untick(app.source());

    expect(openPaths(app)).toEqual([NEXT, "Tasks/Call copy.md", PATH].sort());
    expect(app.notices()).toEqual(["2 notes may be the next occurrence, so they all stay"]);
  });

  it("removes the next note after a delete and its Undo", async () => {
    const app = await ticked();
    const gone = await app.remove(app.source());
    await app.restore(gone);
    await app.readAgain();
    pass(60);
    await app.untick(app.source());

    expect(openPaths(app)).toEqual([PATH]);
  });

  it("says so when the next note does not go, and removes it on a later untick", async () => {
    const app = await ticked();
    app.vault.hooks.failNext("remove", "Call 2026-11-09.md");
    await app.untick(app.source());
    expect(openPaths(app)).toEqual([NEXT, PATH]);
    expect(app.notices().join()).toContain("could not be taken back");

    await app.tick(app.source());
    await app.untick(app.source());
    expect(openPaths(app)).toEqual([PATH]);
  });

  it("removes only the note it made when the user copied it", async () => {
    const app = await ticked();
    app.vault.hooks.write("Tasks/Call copy.md", app.vault.hooks.read(NEXT) ?? "");
    await app.readAgain();
    await app.untick(app.source());

    expect(openPaths(app)).toEqual(["Tasks/Call copy.md", PATH]);
    expect(app.notices()).toHaveLength(1);
  });
});

it("an untick keeps two open notes that ticks of the task made", async () => {
  const app = await ticked();
  await app.edit(app.rowAt(NEXT)!, { recurrence: null });
  await app.tick(app.rowAt(NEXT)!);
  await app.untick(app.source());
  await app.edit(app.source(), { due: "2026-12-01" });
  await app.tick(app.source());
  await app.untick(app.rowAt(NEXT)!);
  const before = openPaths(app);
  expect(before).toEqual([NEXT, "Tasks/Call 2026-12-08.md"]);
  await app.untick(app.source());

  expect(openPaths(app)).toEqual([...before, PATH]);
  expect(app.notices()).toContain("2 notes may be the next occurrence, so they all stay");
});

describe("a tick", () => {
  it("carries on a series whose next note ended it, once the task has a new date", async () => {
    const app = await ticked();
    const next = () => app.rowAt(NEXT)!;
    await app.edit(next(), { recurrence: null });
    await app.tick(next());
    await app.untick(app.source());
    await app.edit(app.source(), { due: "2026-12-01" });
    await app.tick(app.source());

    expect(openPaths(app)).toEqual(["Tasks/Call 2026-12-08.md"]);
  });

  it("makes no note while a later one of the series is open", async () => {
    const app = await ticked();
    await app.tick(app.rowAt(NEXT)!);
    await app.untick(app.source());
    await app.edit(app.source(), { due: "2026-12-01", name: "Call Dad" });
    await app.restart();
    await app.press(app.source(), "done");
    await app.readAgain();

    expect(openPaths(app)).toEqual(["Tasks/Call 2026-11-16.md"]);
  });
});
