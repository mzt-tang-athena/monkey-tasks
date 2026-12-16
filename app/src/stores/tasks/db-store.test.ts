import { describe, expect, it } from "vitest";
import {
  Clock,
  importNotes,
  nextRepeatId,
  noteRowId,
  pendingChanges,
  readTaskRow,
  writeCells,
  type Db,
  type NoteFile,
  type RowId,
} from "@monkey-tasks/schemas";
import { openSqlite } from "@monkey-tasks/schemas/sqlite";
import { sampleSeed } from "@/lib/vault/sample/seed";
import type { Press } from "@/lib/alerts/actions";
import type { TaskEdit, TaskItem } from "@/types/task";
import { captureDraft } from "./capture-draft";
import { createDbTaskStore } from "./db-store";
import { evergreenDraft } from "./evergreen-drafts";
import type { TaskStore } from "./task-store";

const DAY = "2026-10-26";
const AT = new Date(2026, 9, 26, 19, 5);

function filesOf(seeds: string[]): NoteFile[] {
  return Object.entries(sampleSeed(seeds, DAY)).map(([path, text]) => ({
    path,
    text,
  }));
}

function setup(seeds: string[] = ["default", "board", "evergreens", "quests"]) {
  const db = openSqlite(":memory:");
  const clock = new Clock(db, "phone");
  importNotes(db, clock, filesOf(seeds));
  const store = createDbTaskStore(async () => ({ db, clock }), {
    ringsAt: () => true,
  });
  return { db, clock, store };
}

async function itemNamed(store: TaskStore, name: string): Promise<TaskItem> {
  const { tasks } = await store.load();
  const found = tasks.find((task) => task.name === name);
  if (found == null) {
    throw new Error(`no task named ${name}`);
  }
  return found;
}

function rowNamed(db: Db, name: string) {
  const row = db.get<{ id: RowId }>(
    "SELECT id FROM tasks WHERE name=? AND deleted=0",
    name,
  );
  if (row === undefined) {
    throw new Error(`no row named ${name}`);
  }
  return readTaskRow(db, row.id)!;
}

const edit = (item: TaskItem, over: Partial<TaskEdit> = {}): TaskEdit => ({
  name: item.name,
  kind: item.data?.kind,
  due: item.data?.due ?? null,
  recurrence: item.data?.recurrence ?? null,
  list: null,
  reminders: item.data?.reminders ?? [],
  alertWeight: item.data?.["alert weight"] ?? "quiet",
  body: item.body,
  ...over,
});

const pressOf = (
  taskId: string,
  action: Press["action"],
  base?: number,
): Press => ({
  taskId,
  base,
  action,
  name: "x",
  at: AT.getTime(),
});

describe("the database store reads", () => {
  it("loads every kind the screens read, and the lists", async () => {
    const { store } = setup();
    const snapshot = await store.load();
    const kinds = new Set(snapshot.tasks.map((task) => task.data?.kind));
    expect(kinds).toEqual(
      new Set(["[[tasks]]", "[[deeds]]", "[[quests]]", "[[series]]"]),
    );
    expect(snapshot.lists.map((list) => list.name)).toContain("Focus");
    expect(snapshot.broken).toEqual([]);
    expect(snapshot.tasks.every((task) => task.errors == null)).toBe(true);
  });

  it("hides a deleted row", async () => {
    const { store, db, clock } = setup(["default"]);
    const row = rowNamed(db, "Pay water bill");
    writeCells(db, clock, "tasks", row.id, { deleted: true });
    const names = (await store.load()).tasks.map((task) => task.name);
    expect(names).not.toContain("Pay water bill");
  });
});

describe("tick and untick", () => {
  it("ticks a plain task with no successor", async () => {
    const { store, db } = setup(["default"]);
    const item = await itemNamed(store, "Pay water bill");
    const done = await store.tick(item.id, { to: "done", spawn: false, at: AT });
    expect(done.after.data?.completed).toBeTruthy();
    expect(done.successor).toBeUndefined();
    expect(readTaskRow(db, item.id as RowId)?.completed).not.toBeNull();
  });

  it("ticks a repeat and makes the next row from the id and the due", async () => {
    const { store, db } = setup(["default"]);
    const item = await itemNamed(store, "Supplements");
    const done = await store.tick(item.id, { to: "done", spawn: true, at: AT });
    const next = done.successor;
    expect(next).toBeDefined();
    expect(next?.id).toBe(nextRepeatId(item.id as RowId, "2026-10-27T19:00"));
    expect(next?.data?.due).toBe("2026-10-27T19:00");
    expect(next?.data?.["recurrence previous"]).toBe("[[Supplements]]");
    expect(readTaskRow(db, next!.id as RowId)?.previous_id).toBe(item.id);
  });

  it("links the next row to the file stem, not the title", async () => {
    const { store, db, clock } = setup(["default"]);
    const row = rowNamed(db, "Supplements");
    writeCells(db, clock, "tasks", row.id, { title: "Take supplements" });
    const done = await store.tick(row.id, { to: "done", spawn: true, at: AT });
    const next = readTaskRow(db, done.successor!.id as RowId)!;
    expect(next.title).toBe("Take supplements");
    expect(next.name).toBe("Take supplements 2026-10-27");
    expect(done.successor?.data?.["recurrence previous"]).toBe(
      "[[Supplements]]",
    );
    expect(next.previous_id).toBe(row.id);
  });

  it("makes one next row when the same repeat ticks again", async () => {
    const { store, db } = setup(["default"]);
    const item = await itemNamed(store, "Supplements");
    await store.tick(item.id, { to: "done", spawn: true, at: AT });
    await store.tick(item.id, { to: "open", spawn: false, at: AT });
    const again = await store.tick(item.id, { to: "done", spawn: true, at: AT });
    expect(again.successor).toBeDefined();
    const nexts = db.all(
      "SELECT id FROM tasks WHERE previous_id=? AND deleted=0",
      item.id,
    );
    expect(nexts).toHaveLength(1);
  });

  it("makes one next row id when two devices tick one repeat for one due day", async () => {
    const a = setup(["default"]);
    const b = setup(["default"]);
    const ia = await itemNamed(a.store, "Supplements");
    const ib = await itemNamed(b.store, "Supplements");
    const da = await a.store.tick(ia.id, { to: "done", spawn: true, at: AT });
    const db = await b.store.tick(ib.id, { to: "done", spawn: true, at: AT });
    expect(ia.id).toBe(ib.id);
    expect(da.successor?.id).toBe(db.successor?.id);
  });

  it("makes two next rows when two devices tick for different due days", async () => {
    const a = setup(["default"]);
    const b = setup(["default"]);
    const ia = await itemNamed(a.store, "Supplements");
    const ib = await itemNamed(b.store, "Supplements");
    await a.store.patch(ia.id, { due: "2026-11-02T19:00" });
    const da = await a.store.tick(ia.id, { to: "done", spawn: true, at: AT });
    const db = await b.store.tick(ib.id, { to: "done", spawn: true, at: AT });
    expect(da.successor?.id).not.toBe(db.successor?.id);
    const after = readTaskRow(b.db, db.successor!.id as RowId)!;
    const { id: _id, ...cells } = after;
    writeCells(a.db, a.clock, "tasks", db.successor!.id as RowId, cells);
    const ids = new Set([da.successor!.id, db.successor!.id]);
    const live = (await a.store.load()).tasks.filter((task) =>
      ids.has(task.id),
    );
    expect(live.map((task) => task.data?.due).sort()).toEqual([
      "2026-10-27T19:00",
      "2026-11-03T19:00",
    ]);
  });

  it("does nothing for a tick the task already holds", async () => {
    const { store, db } = setup(["default"]);
    const item = await itemNamed(store, "Pay water bill");
    await store.tick(item.id, { to: "done", spawn: false, at: AT });
    const changes = pendingChanges(db).length;
    await store.tick(item.id, { to: "done", spawn: false, at: AT });
    expect(pendingChanges(db)).toHaveLength(changes);
  });

  it("unticks and takes back an untouched next row", async () => {
    const { store, db } = setup(["default"]);
    const item = await itemNamed(store, "Supplements");
    const done = await store.tick(item.id, { to: "done", spawn: true, at: AT });
    const undone = await store.tick(item.id, {
      to: "open",
      spawn: false,
      at: AT,
    });
    expect(undone.after.data?.completed).toBeUndefined();
    expect(undone.removed?.id).toBe(done.successor?.id);
    expect(readTaskRow(db, done.successor!.id as RowId)?.deleted).toBe(true);
  });

  it("keeps an edited next row on untick and says so", async () => {
    const { store, db, clock } = setup(["default"]);
    const item = await itemNamed(store, "Supplements");
    const done = await store.tick(item.id, { to: "done", spawn: true, at: AT });
    writeCells(db, clock, "tasks", done.successor!.id as RowId, {
      title: "Edited",
    });
    const undone = await store.tick(item.id, {
      to: "open",
      spawn: false,
      at: AT,
    });
    expect(undone.removed).toBeUndefined();
    expect(undone.notice).toMatch(/edited/);
    expect(readTaskRow(db, done.successor!.id as RowId)?.deleted).toBe(false);
  });

  it("moves a quest's due onto the day it was ticked", async () => {
    const { store } = setup(["quests"]);
    const quest = (await store.load()).tasks.find(
      (task) => task.data?.kind === "[[quests]]",
    )!;
    const done = await store.tick(quest.id, {
      to: "done",
      spawn: false,
      at: AT,
    });
    expect(done.after.data?.due?.slice(0, 10)).toBe("2026-10-26");
  });

  it("gives a deed done status with its completed time", async () => {
    const { store } = setup(["board"]);
    const deed = await itemNamed(store, "Ship the board design");
    const done = await store.tick(deed.id, {
      to: "done",
      spawn: false,
      at: AT,
    });
    expect(done.after.data).toMatchObject({ status: "[[done]]" });
    expect(done.after.data?.completed).toBeTruthy();
    const open = await store.tick(deed.id, {
      to: "open",
      spawn: false,
      at: AT,
    });
    expect(open.after.data).toMatchObject({ status: "[[active]]" });
    expect(open.after.data?.completed).toBeUndefined();
  });

  it("refuses a task that is gone", async () => {
    const { store } = setup(["default"]);
    await expect(
      store.tick("pending://1", { to: "done", spawn: false, at: AT }),
    ).rejects.toThrow("the task is gone");
  });
});

describe("patch, reorder and kind changes", () => {
  it("writes only the cells a patch changes", async () => {
    const { store, db } = setup(["default"]);
    const item = await itemNamed(store, "Pay water bill");
    const before = pendingChanges(db).length;
    const written = await store.patch(item.id, { due: "2026-11-02" });
    expect(written.after.data?.due).toBe("2026-11-02");
    const added = pendingChanges(db).slice(before);
    expect(added.map((change) => change.column)).toEqual(["due"]);
  });

  it("writes nothing for a patch that changes nothing", async () => {
    const { store, db } = setup(["default"]);
    const item = await itemNamed(store, "Pay water bill");
    const before = pendingChanges(db).length;
    const written = await store.patch(item.id, {});
    expect(written.after.rev).toBe(item.rev);
    expect(pendingChanges(db)).toHaveLength(before);
  });

  it("links a list by name and an unknown list stays a link", async () => {
    const { store, db } = setup(["default"]);
    const item = await itemNamed(store, "Pay water bill");
    const listed = await store.patch(item.id, { list: "[[Focus]]" });
    expect(listed.after.data?.list).toBe("[[Focus]]");
    expect(readTaskRow(db, item.id as RowId)?.list_id).toBe(
      db.get<{ id: string }>("SELECT id FROM lists WHERE name='Focus'")?.id,
    );
    const stray = await store.patch(item.id, { list: "[[Nowhere]]" });
    expect(stray.after.data?.list).toBe("[[Nowhere]]");
  });

  it("reorders several rows in one transaction", async () => {
    const { store, db } = setup(["default"]);
    const a = await itemNamed(store, "Pay water bill");
    const b = await itemNamed(store, "Read the meter");
    const moved = await store.reorder([
      { id: a.id, order: 1 },
      { id: b.id, order: 2 },
    ]);
    expect(moved.map((entry) => entry.after.data?.order)).toEqual([1, 2]);
    expect(readTaskRow(db, a.id as RowId)?.sort_order).toBe(1);
  });

  it("leaves every row unmoved when a reorder fails part way", async () => {
    const { db, clock } = setup(["default"]);
    const failing = createDbTaskStore(async () => ({ db, clock }), {
      ringsAt: () => true,
      fault: (point) => {
        if (point === "after-row") {
          throw new Error("killed");
        }
      },
    });
    const a = await itemNamed(failing, "Pay water bill");
    const b = await itemNamed(failing, "Read the meter");
    await expect(
      failing.reorder([
        { id: a.id, order: 1 },
        { id: b.id, order: 2 },
      ]),
    ).rejects.toThrow("killed");
    expect(readTaskRow(db, a.id as RowId)?.sort_order).toBeNull();
    expect(readTaskRow(db, b.id as RowId)?.sort_order).toBeNull();
  });

  it("replaces the row on a kind change and points links at the new id", async () => {
    const { store, db } = setup(["default"]);
    const item = await itemNamed(store, "Supplements");
    const done = await store.tick(item.id, { to: "done", spawn: true, at: AT });
    const next = done.successor!;
    const written = await store.patch(item.id, {
      kind: "[[deeds]]",
      status: "[[dropped]]",
    });
    expect(written.after.id).not.toBe(item.id);
    expect(written.after.data).toMatchObject({
      kind: "[[deeds]]",
      status: "[[dropped]]",
    });
    expect(readTaskRow(db, item.id as RowId)?.deleted).toBe(true);
    expect(readTaskRow(db, next.id as RowId)?.previous_id).toBe(
      written.after.id,
    );
    const ids = (await store.load()).tasks.map((task) => task.id);
    expect(ids).toContain(written.after.id);
    expect(ids).not.toContain(item.id);
  });
});

describe("create and capture", () => {
  const parsed = { name: "Water the herbs", due: "2026-10-28" };

  it("names the row from the path of its markdown copy", async () => {
    const { store } = setup(["default"]);
    const row = await store.create(captureDraft(parsed, { kind: "main" }));
    expect(row.id).toBe(noteRowId("Tasks/Water the herbs.md"));
    expect(row.data?.due).toBe("2026-10-28");
  });

  it("gives a taken name a counter and keeps the typed name as the title", async () => {
    const { store } = setup(["default"]);
    await store.create(captureDraft(parsed, { kind: "main" }));
    const second = await store.create(captureDraft(parsed, { kind: "main" }));
    expect(second.data?.title).toBe("Water the herbs");
    const rows = (await store.load()).tasks.filter(
      (task) =>
        task.data?.title === "Water the herbs" ||
        task.name === "Water the herbs",
    );
    expect(rows).toHaveLength(2);
  });

  it("captures a deed on the board and a task on a list", async () => {
    const { store } = setup(["default"]);
    const deed = await store.create(
      captureDraft({ name: "Plan" }, { kind: "board" }),
    );
    expect(deed.data).toMatchObject({
      kind: "[[deeds]]",
      status: "[[backlog]]",
    });
    const listed = await store.create(
      captureDraft({ name: "Order seeds" }, { kind: "list", name: "Focus" }),
    );
    expect(listed.data?.list).toBe("[[Focus]]");
  });

  it("makes an evergreen and places a dated task from it", async () => {
    const { store, db } = setup(["default"]);
    const evergreen = await store.create(evergreenDraft("Read a poem"));
    expect(evergreen.data).toMatchObject({
      kind: "[[series]]",
      makes: "[[tasks]]",
    });
    const placed = await store.placeOccurrence(
      evergreen.id,
      "2026-10-29",
      "2026-10-26T10:00",
    );
    expect(placed.data).toMatchObject({
      due: "2026-10-29",
      series: "[[Read a poem]]",
    });
    expect(readTaskRow(db, placed.id as RowId)?.series_id).toBe(evergreen.id);
    const again = await store.placeOccurrence(
      evergreen.id,
      "2026-10-29",
      "2026-10-26T10:00",
    );
    expect(again.id).not.toBe(placed.id);
  });

  it("revives a deleted row of the same name with clean cells", async () => {
    const { store } = setup(["default"]);
    const first = await store.create(captureDraft(parsed, { kind: "main" }));
    await store.patch(first.id, { reminders: ["2026-10-28T09:00"] });
    await store.remove(first.id);
    const again = await store.create(
      captureDraft({ name: parsed.name }, { kind: "main" }),
    );
    expect(again.id).toBe(first.id);
    expect(again.data?.due).toBeUndefined();
    expect(again.data?.reminders).toBeUndefined();
  });
});

describe("the editor", () => {
  it("saves against the revision it read", async () => {
    const { store } = setup(["default"]);
    const item = await itemNamed(store, "Pay water bill");
    const saved = await store.saveEdit(
      item.id,
      edit(item, { due: "2026-11-03" }),
      item.rev,
    );
    expect(saved.after.data?.due).toBe("2026-11-03");
    await expect(
      store.saveEdit(item.id, edit(item, { due: "2026-11-04" }), item.rev),
    ).rejects.toThrow("changed");
  });

  it("refuses a save after another write changed the row", async () => {
    const { store, db, clock } = setup(["default"]);
    const item = await itemNamed(store, "Pay water bill");
    writeCells(db, clock, "tasks", item.id as RowId, { body: "x" });
    await expect(store.saveEdit(item.id, edit(item), item.rev)).rejects.toThrow(
      "changed",
    );
  });

  it("refuses a save after a same-length edit changed the row", async () => {
    const { store, db, clock } = setup(["default"]);
    const item = await itemNamed(store, "Pay water bill");
    const before = rowNamed(db, "Pay water bill");
    const same = (before.title ?? before.name).replace("Pay", "Buy");
    expect(same.length).toBe((before.title ?? before.name).length);
    writeCells(db, clock, "tasks", item.id as RowId, { title: same });
    await expect(
      store.saveEdit(item.id, edit(item, { due: "2026-11-03" }), item.rev),
    ).rejects.toThrow("changed");
  });

  it("renames by setting the title, never the name", async () => {
    const { store, db } = setup(["default"]);
    const item = await itemNamed(store, "Pay water bill");
    const saved = await store.saveEdit(
      item.id,
      edit(item, { name: "Buy first class stamps" }),
      item.rev,
    );
    expect(saved.after.name).toBe("Buy first class stamps");
    const row = readTaskRow(db, item.id as RowId)!;
    expect(row.title).toBe("Buy first class stamps");
    expect(row.name).toBe("Pay water bill");
  });

  it("changes a task into a quest as a new row", async () => {
    const { store, db } = setup(["default"]);
    const item = await itemNamed(store, "Pay water bill");
    const saved = await store.saveEdit(
      item.id,
      edit(item, { kind: "[[quests]]", due: "2026-11-05" }),
      item.rev,
    );
    expect(saved.after.id).not.toBe(item.id);
    expect(saved.after.data).toMatchObject({
      kind: "[[quests]]",
      due: "2026-11-05",
    });
    expect(readTaskRow(db, item.id as RowId)?.deleted).toBe(true);
  });
});

describe("delete, restore and clear done", () => {
  it("deletes to a tombstone and restores the same row", async () => {
    const { store, db } = setup(["default"]);
    const item = await itemNamed(store, "Pay water bill");
    const deleted = await store.remove(item.id);
    expect(readTaskRow(db, item.id as RowId)?.deleted).toBe(true);
    const restored = await store.restore(deleted);
    expect(restored.id).toBe(item.id);
    expect(restored.name).toBe("Pay water bill");
    expect(readTaskRow(db, item.id as RowId)?.deleted).toBe(false);
  });

  it("restores under a counter when another row took the name meanwhile", async () => {
    const { store, db, clock } = setup(["default"]);
    const item = await itemNamed(store, "Pay water bill");
    const deleted = await store.remove(item.id);
    writeCells(db, clock, "tasks", "c".repeat(20) as RowId, {
      kind: "tasks",
      name: "Pay water bill",
      created: "2026-10-26",
    });
    const restored = await store.restore(deleted);
    expect(restored.id).toBe(item.id);
    expect(readTaskRow(db, item.id as RowId)?.name).toBe("Pay water bill (1)");
    const names = (await store.load()).tasks.map((task) => task.name);
    expect(names.filter((name) => name.startsWith("Pay water bill"))).toEqual(
      expect.arrayContaining(["Pay water bill", "Pay water bill (1)"]),
    );
  });

  it("restores a row that was captured again under its name", async () => {
    const { store } = setup(["default"]);
    const item = await itemNamed(store, "Pay water bill");
    const deleted = await store.remove(item.id);
    const again = await store.create(
      captureDraft({ name: "Pay water bill" }, { kind: "main" }),
    );
    const restored = await store.restore(deleted);
    expect(again.id).toBe(item.id);
    expect(restored.id).toBe(item.id);
    expect(restored.name).toBe("Pay water bill");
  });

  it("restores a row that is already live without a second write", async () => {
    const { store, db } = setup(["default"]);
    const item = await itemNamed(store, "Pay water bill");
    const deleted = await store.remove(item.id);
    await store.restore(deleted);
    const before = pendingChanges(db).length;
    await store.restore(deleted);
    expect(pendingChanges(db)).toHaveLength(before);
  });

  it("clears the done rows and keeps one a sync reopened", async () => {
    const { store, db, clock } = setup(["default"]);
    const a = await itemNamed(store, "Pay water bill");
    const b = await itemNamed(store, "Read the meter");
    await store.tick(a.id, { to: "done", spawn: false, at: AT });
    await store.tick(b.id, { to: "done", spawn: false, at: AT });
    writeCells(db, clock, "tasks", b.id as RowId, { completed: null });
    const cleared = await store.clearCompleted([a, b]);
    expect(cleared.removed.map((task) => task.id)).toEqual([a.id]);
    expect(cleared.kept.map((task) => task.id)).toEqual([b.id]);
    expect(cleared.notice).toMatch(/reopened/);
  });
});

describe("a press", () => {
  it("finishes a repeat with its next row, and a replay changes nothing", async () => {
    const { store, db } = setup(["default"]);
    const item = await itemNamed(store, "Supplements");
    const press = pressOf(item.id, { kind: "done" });
    const applied = await store.press(press);
    expect(applied?.after.data?.completed).toBeTruthy();
    expect(applied?.successor?.data?.due).toBe("2026-10-27T19:00");
    const changes = pendingChanges(db).length;
    const replay = await store.press(press);
    expect(replay?.before).toBeNull();
    expect(replay?.successor?.id).toBe(applied?.successor?.id);
    expect(pendingChanges(db)).toHaveLength(changes);
  });

  it.each([
    ["Supplements", { kind: "done" } as const],
    ["Supplements", { kind: "drop" } as const],
    [
      "Pay water bill",
      { kind: "reschedule", target: "2026-10-30T09:00" } as const,
    ],
  ])("changes nothing when %s gets the same press again (%o)", async (name, action) => {
    const { store, db } = setup(["default"]);
    const item = await itemNamed(store, name);
    const press = pressOf(item.id, action);
    await store.press(press);
    const snapshot = JSON.stringify([
      db.all("SELECT * FROM tasks ORDER BY id"),
      db.all("SELECT * FROM log ORDER BY stamp, tbl, row, col"),
    ]);
    const pending = pendingChanges(db).length;

    await store.press(press);
    await store.press(press);

    expect(pendingChanges(db)).toHaveLength(pending);
    expect(
      JSON.stringify([
        db.all("SELECT * FROM tasks ORDER BY id"),
        db.all("SELECT * FROM log ORDER BY stamp, tbl, row, col"),
      ]),
    ).toBe(snapshot);
  });

  it("drops a task into a dropped deed and spawns a repeat", async () => {
    const { store, db } = setup(["default"]);
    const item = await itemNamed(store, "Supplements");
    const applied = await store.press(pressOf(item.id, { kind: "drop" }));
    expect(applied?.after.data).toMatchObject({
      kind: "[[deeds]]",
      status: "[[dropped]]",
    });
    expect(applied?.successor?.data?.due).toBe("2026-10-27T19:00");
    expect(
      readTaskRow(db, applied!.successor!.id as RowId)?.previous_id,
    ).toBe(applied?.after.id);
  });

  it("reschedules a task and moves its ring", async () => {
    const { store } = setup(["default"]);
    const item = await itemNamed(store, "Pay water bill");
    const applied = await store.press(
      pressOf(item.id, { kind: "reschedule", target: "2026-10-30T09:00" }),
    );
    expect(applied?.after.data).toMatchObject({
      due: "2026-10-30T09:00",
      reminders: ["2026-10-30T09:00"],
    });
    expect(applied?.before?.data.due).not.toBe("2026-10-30T09:00");
  });

  it("writes nothing for a press whose ring has moved on", async () => {
    const { db, clock } = setup(["default"]);
    const store = createDbTaskStore(async () => ({ db, clock }), {
      ringsAt: () => false,
    });
    const item = await itemNamed(store, "Pay water bill");
    const changes = pendingChanges(db).length;
    const applied = await store.press(pressOf(item.id, { kind: "done" }, 123));
    expect(applied).toBeNull();
    expect(pendingChanges(db)).toHaveLength(changes);
  });

  it("lands a reminder press on a task just captured", async () => {
    const { store, db, clock } = setup(["default"]);
    const created = await store.create(
      captureDraft({ name: "Milk", due: "2026-10-27" }, { kind: "main" }),
    );
    const cold = createDbTaskStore(async () => ({ db, clock }), {
      ringsAt: () => true,
    });
    const applied = await cold.press(
      pressOf(created.id, { kind: "done" }, 123),
    );
    expect(applied?.after.id).toBe(created.id);
    expect(applied?.after.data?.completed).toBeTruthy();
    expect(readTaskRow(db, created.id as RowId)?.completed).toBeTruthy();
  });

  it("lands a reminder press on a spawned successor", async () => {
    const { store, db, clock } = setup(["default"]);
    const item = await itemNamed(store, "Supplements");
    const ticked = await store.tick(item.id, {
      to: "done",
      spawn: true,
      at: AT,
    });
    const successor = ticked.successor;
    expect(successor).not.toBeNull();
    const cold = createDbTaskStore(async () => ({ db, clock }), {
      ringsAt: () => true,
    });
    const applied = await cold.press(
      pressOf(successor!.id, { kind: "drop" }, 123),
    );
    expect(applied?.after.data?.status).toBe("[[dropped]]");
    expect(applied?.before?.id).toBe(successor!.id);
    expect(readTaskRow(db, applied!.after.id as RowId)?.deleted).toBe(false);
  });

  it("fails for a task that is gone", async () => {
    const { store } = setup(["default"]);
    await expect(
      store.press(pressOf("f".repeat(20), { kind: "done" })),
    ).rejects.toThrow("the task is gone");
  });
});

describe("a store whose database is not open yet", () => {
  it("retries the open after a failure", async () => {
    const db = openSqlite(":memory:");
    const clock = new Clock(db, "phone");
    let attempts = 0;
    const store: TaskStore = createDbTaskStore(
      async () => {
        attempts += 1;
        if (attempts === 1) {
          throw new Error("still opening");
        }
        return { db, clock };
      },
      { ringsAt: () => true },
    );
    await expect(store.load()).rejects.toThrow("still opening");
    expect((await store.load()).tasks).toEqual([]);
  });
});
