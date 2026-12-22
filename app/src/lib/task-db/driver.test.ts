import { DatabaseSync } from "node:sqlite";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  Clock,
  migrate,
  readTaskRow,
  writeCells,
  type RowId,
} from "@mzt-tang-athena/schemas";
import { dbFromExpo, OPEN_PRAGMAS, type ExpoHandle } from "./driver";

function expoLike(file: string): { handle: ExpoHandle; raw: DatabaseSync } {
  const raw = new DatabaseSync(file);
  const handle: ExpoHandle = {
    execSync: (source) => raw.exec(source),
    runSync: (source, ...params) => raw.prepare(source).run(...params),
    getFirstSync: <T>(source: string, ...params: (string | number | null)[]) =>
      (raw.prepare(source).get(...params) as T | undefined) ?? null,
    getAllSync: <T>(source: string, ...params: (string | number | null)[]) =>
      raw.prepare(source).all(...params) as T[],
  };
  return { handle, raw };
}

const folders: string[] = [];
afterEach(() => {
  for (const folder of folders.splice(0)) {
    rmSync(folder, { recursive: true, force: true });
  }
});

function openFile() {
  const folder = mkdtempSync(join(tmpdir(), "task-db-"));
  folders.push(folder);
  const opened = expoLike(join(folder, "tasks.db"));
  opened.handle.execSync(OPEN_PRAGMAS);
  return opened;
}

const ID = "a".repeat(20) as RowId;

describe("dbFromExpo", () => {
  it("runs the sync core: a written row reads back", () => {
    const { handle } = openFile();
    const db = dbFromExpo(handle);
    migrate(db);
    const clock = new Clock(db, "phone");
    writeCells(db, clock, "tasks", ID, {
      kind: "tasks",
      name: "Call Mum",
      created: "2026-12-15",
    });
    expect(readTaskRow(db, ID)).toMatchObject({
      id: ID,
      name: "Call Mum",
      created: "2026-12-15",
      deleted: false,
    });
  });

  it("reads a missing row as undefined, not null", () => {
    const db = dbFromExpo(openFile().handle);
    migrate(db);
    expect(db.get("SELECT 1 FROM tasks WHERE id=?", "none")).toBeUndefined();
  });

  it("keeps the clock across a restart", () => {
    const first = openFile();
    const db = dbFromExpo(first.handle);
    migrate(db);
    const clock = new Clock(db, "phone", { now: () => 1_800_000_000_000 });
    writeCells(db, clock, "tasks", ID, {
      kind: "tasks",
      name: "Call Mum",
      created: "2026-12-15",
    });
    const stamps = db.all<{ stamp: string }>("SELECT stamp FROM log");
    const later = new Clock(db, "phone", { now: () => 1_700_000_000_000 });
    writeCells(db, later, "tasks", ID, { title: "Phone Mum" });
    const next = db.all<{ stamp: string }>("SELECT stamp FROM log");
    expect((next.at(-1)?.stamp ?? "") > (stamps.at(-1)?.stamp ?? "")).toBe(true);
  });

  it("commits a transaction and returns its value", () => {
    const db = dbFromExpo(openFile().handle);
    migrate(db);
    const value = db.transaction(() => {
      db.run("INSERT INTO meta(k,v) VALUES('probe','1')");
      return 7;
    });
    expect(value).toBe(7);
    expect(db.get<{ v: string }>("SELECT v FROM meta WHERE k='probe'")?.v).toBe(
      "1",
    );
  });

  it("rolls a failed transaction back whole", () => {
    const db = dbFromExpo(openFile().handle);
    migrate(db);
    expect(() =>
      db.transaction(() => {
        db.run("INSERT INTO meta(k,v) VALUES('probe','1')");
        throw new Error("killed");
      }),
    ).toThrow("killed");
    expect(db.get("SELECT v FROM meta WHERE k='probe'")).toBeUndefined();
    db.transaction(() => db.run("INSERT INTO meta(k,v) VALUES('probe','2')"));
    expect(db.get<{ v: string }>("SELECT v FROM meta WHERE k='probe'")?.v).toBe(
      "2",
    );
  });

  it("tells a listener after a commit, never after a rollback", () => {
    const heard: string[] = [];
    const db = dbFromExpo(openFile().handle, () => {
      heard.push("commit");
    });
    migrate(db);
    heard.length = 0;
    expect(() =>
      db.transaction(() => {
        db.run("INSERT INTO meta(k,v) VALUES('probe','1')");
        throw new Error("killed");
      }),
    ).toThrow("killed");
    expect(heard).toEqual([]);
    db.transaction(() => db.run("INSERT INTO meta(k,v) VALUES('probe','2')"));
    expect(heard).toEqual(["commit"]);
  });

  it("keeps a write whose listener throws", () => {
    const db = dbFromExpo(openFile().handle, () => {
      throw new Error("listener broke");
    });
    migrate(db);
    expect(db.transaction(() => 5)).toBe(5);
  });

  it("opens in WAL with synchronous NORMAL", () => {
    const { handle } = openFile();
    const db = dbFromExpo(handle);
    expect(
      db.get<{ journal_mode: string }>("PRAGMA journal_mode")?.journal_mode,
    ).toBe("wal");
    expect(
      db.get<{ synchronous: number }>("PRAGMA synchronous")?.synchronous,
    ).toBe(1);
  });

  it("makes a second writer wait for the first", () => {
    const first = openFile();
    const folderFile = first.raw.prepare("PRAGMA database_list").get() as {
      file: string;
    };
    const second = expoLike(folderFile.file);
    second.handle.execSync(OPEN_PRAGMAS);
    second.handle.execSync("PRAGMA busy_timeout=50");
    const a = dbFromExpo(first.handle);
    const b = dbFromExpo(second.handle);
    migrate(a);
    a.transaction(() => {
      a.run("INSERT INTO meta(k,v) VALUES('probe','1')");
      expect(() => b.transaction(() => undefined)).toThrow(/locked|busy/i);
    });
    b.transaction(() => b.run("INSERT INTO meta(k,v) VALUES('later','2')"));
    expect(a.get<{ v: string }>("SELECT v FROM meta WHERE k='later'")?.v).toBe(
      "2",
    );
  });
});
