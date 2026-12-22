import { beforeEach, describe, expect, it } from "vitest";
import {
  Clock,
  importNotes,
  writeCells,
  type Db,
  type NoteFile,
  type RowId,
} from "@mzt-tang-athena/schemas";
import { openSqlite } from "@mzt-tang-athena/schemas/sqlite";
import { sampleSeed } from "@/lib/vault/sample/seed";
import { rowsFromNotes } from "./task-notes";
import { createTaskRepository, rowUri } from "./db-repository";

const DAY = "2026-10-26";

function filesOf(seeds: string[]): NoteFile[] {
  return Object.entries(sampleSeed(seeds, DAY)).map(([path, text]) => ({
    path,
    text,
  }));
}

function seeded(seeds: string[]) {
  const db = openSqlite(":memory:");
  const clock = new Clock(db, "phone");
  const report = importNotes(db, clock, filesOf(seeds));
  return { db, clock, report, repo: createTaskRepository(db) };
}

const nameOf = (item: { name: string }) => item.name;

describe("the task repository", () => {
  describe("reads rows as screens read notes", () => {
    const { repo, db } = seeded(["default", "board", "evergreens", "quests"]);
    const notes = filesOf(["default", "board", "evergreens", "quests"]).map(
      ({ path, text }) => ({
        uri: path,
        fileName: path.slice(path.lastIndexOf("/") + 1),
        text,
      }),
    );
    const fromNotes = rowsFromNotes(notes);
    const items = repo.tasks();

    it("holds some rows to compare", () => {
      expect(items.length).toBeGreaterThan(8);
      expect(db.all("SELECT id FROM tasks").length).toBe(items.length);
    });

    it("gives each row the data and body its note gives", () => {
      const byName = new Map(fromNotes.map((item) => [item.name, item]));
      for (const item of items) {
        const note = byName.get(item.name);
        expect(note, item.name).toBeDefined();
        expect(item.data, item.name).toEqual(note?.data);
        expect(item.body, item.name).toBe(note?.body);
        expect(item.errors, item.name).toBeUndefined();
      }
    });

    it("uses the row id as the item id", () => {
      for (const item of items) {
        const row = db.get<{ id: string; name: string }>(
          "SELECT id, name FROM tasks WHERE id=?",
          item.id,
        );
        expect(row?.id).toBe(item.id);
        expect(item.uri).toBe(rowUri(item.id));
        expect(item.fileName).toBe(`${row?.name}.md`);
      }
    });
  });

  it("links a task to its list by name", () => {
    const { db, repo } = seeded(["default"]);
    const list = db.get<{ id: string }>(
      "SELECT id FROM lists WHERE name='Focus'",
    );
    const task = db.get<{ id: string }>("SELECT id FROM tasks");
    expect(list).toBeDefined();
    expect(task).toBeDefined();
    const clock = new Clock(db, "phone");
    writeCells(db, clock, "tasks", task?.id as RowId, {
      list_id: list?.id as RowId,
    });
    const item = repo.task(task?.id ?? "");
    expect(item?.data).toMatchObject({ list: "[[Focus]]" });
  });

  it("reads one row by id, and null for an unknown id", () => {
    const { db, repo } = seeded(["default"]);
    const row = db.get<{ id: string; name: string }>(
      "SELECT id, name FROM tasks",
    );
    expect(repo.task(row?.id ?? "")?.name).toBe(row?.name);
    expect(repo.task("0".repeat(16))).toBeNull();
  });

  describe("with a deleted row", () => {
    let db: Db;
    let id: RowId;
    let repo: ReturnType<typeof createTaskRepository>;
    beforeEach(() => {
      const made = seeded(["default"]);
      db = made.db;
      repo = made.repo;
      id = db.get<{ id: string }>("SELECT id FROM tasks")?.id as RowId;
      writeCells(db, made.clock, "tasks", id, { deleted: true });
    });

    it("hides it from the list and from a read by id", () => {
      expect(repo.tasks().map((item) => item.id)).not.toContain(id);
      expect(repo.task(id)).toBeNull();
    });
  });

  it("reads deeds with their status", () => {
    const { repo } = seeded(["board"]);
    const deed = repo.tasks().find((item) => item.name === "Ship the board design");
    expect(deed?.data).toMatchObject({ status: "[[active]]" });
  });

  it("lists lists by name", () => {
    const { repo, db } = seeded(["default"]);
    const row = db.get<{ id: string }>("SELECT id FROM lists WHERE name='Focus'");
    const lists = repo.lists();
    const names = lists.map(nameOf);
    expect(names).toContain("Focus");
    expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b)));
    expect(lists.find((list) => list.name === "Focus")?.uri).toBe(
      rowUri(row?.id ?? ""),
    );
  });

  it("reads an empty database as no rows", () => {
    const db = openSqlite(":memory:");
    const repo = createTaskRepository(db);
    expect(repo.tasks()).toEqual([]);
    expect(repo.lists()).toEqual([]);
  });
});
