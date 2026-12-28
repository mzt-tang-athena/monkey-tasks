import * as React from "react";
import { renderHook } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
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
    () => ({ tick: useTickTask(), edit: useEditTask() }),
    { wrapper },
  );
  return {
    read,
    rows: () => cachedRows(client, MEMORY_ROOT),
    tick: (row: TaskItem, to: "done" | "open") => result.current.tick(row, to),
    edit: (row: TaskItem, edit: TaskEdit) => result.current.edit(row, edit),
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
      return app.outside(app.following(source)[0], outsideEdits[(turn + seed) % outsideEdits.length]);
    case "tick the next":
      return app.tick(app.following(source)[0]);
    case "restart":
      return app.restart();
  }
}

beforeEach(() => {
  sharedFakeAppFiles.reset();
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
    let changed = false;
    for (const [turn, step] of order.entries()) {

      changed ||= step === "rename" || step === "change" || step === "drop";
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
      const cannotTell = records === "lost" && changed;
      touched ||= cannotTell && step === "untick" && open.length === 2;
      const splits = isOpen(source) && touched;
      expect(open.map((row) => row.fileName)).toHaveLength(splits ? 2 : 1);
      const said = app.notices().slice(step === "restart" ? 0 : told);
      expect(said).toHaveLength(step === "untick" && splits ? 1 : 0);
      if (!edited) {
        expect(said.join()).not.toContain("was edited");
      }
    }
  });
});

const NEXT = "Tasks/Call 2026-11-09.md";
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
  it("removes a next note that Obsidian moved to another name", async () => {
    const app = await ticked();
    await renameFile(app, NEXT, "Tasks/Call next week.md");
    await app.untick(app.source());

    expect(openPaths(app)).toEqual([PATH]);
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

  it("removes only the note it made when the user copied it", async () => {
    const app = await ticked();
    app.vault.hooks.write("Tasks/Call copy.md", app.vault.hooks.read(NEXT) ?? "");
    await app.readAgain();
    await app.untick(app.source());

    expect(openPaths(app)).toEqual(["Tasks/Call copy.md", PATH]);
    expect(app.notices()).toHaveLength(1);
  });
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
