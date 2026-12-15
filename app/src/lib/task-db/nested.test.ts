import { describe, expect, it } from "vitest";
import { Clock, readTaskRow, writeCells, type RowId } from "@monkey-tasks/schemas";
import { openSqlite } from "@monkey-tasks/schemas/sqlite";
import { nestable } from "./nested";

const a = "aaaaaaaaaaaaaaaaaaaa" as RowId;
const b = "bbbbbbbbbbbbbbbbbbbb" as RowId;
const cells = { kind: "tasks", created: "2026-12-15" } as const;

describe("a nestable database", () => {
  it("commits a group of writes as one", () => {
    const db = nestable(openSqlite(":memory:"));
    const clock = new Clock(db, "phone");
    db.transaction(() => {
      writeCells(db, clock, "tasks", a, { ...cells, name: "A" });
      writeCells(db, clock, "tasks", b, { ...cells, name: "B" });
    });
    expect(readTaskRow(db, a)?.name).toBe("A");
    expect(readTaskRow(db, b)?.name).toBe("B");
  });

  it("rolls back every write when one throws", () => {
    const db = nestable(openSqlite(":memory:"));
    const clock = new Clock(db, "phone");
    expect(() =>
      db.transaction(() => {
        writeCells(db, clock, "tasks", a, { ...cells, name: "A" });
        writeCells(db, clock, "tasks", b, { ...cells, name: "B" });
        throw new Error("killed");
      }),
    ).toThrow("killed");
    expect(readTaskRow(db, a)).toBeNull();
    expect(readTaskRow(db, b)).toBeNull();
    expect(db.all("SELECT * FROM log")).toEqual([]);
  });

  it("opens a new transaction after a failed one", () => {
    const db = nestable(openSqlite(":memory:"));
    const clock = new Clock(db, "phone");
    expect(() =>
      db.transaction(() => {
        throw new Error("first");
      }),
    ).toThrow("first");
    writeCells(db, clock, "tasks", a, { ...cells, name: "A" });
    expect(readTaskRow(db, a)?.name).toBe("A");
  });

  it("wraps a wrapped database once", () => {
    const db = nestable(openSqlite(":memory:"));
    expect(nestable(db)).toBe(db);
  });
});
