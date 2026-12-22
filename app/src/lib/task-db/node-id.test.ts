import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { migrate, nodeId, type Db, type DbValue } from "@mzt-tang-athena/schemas";
import { ensureNodeId } from "./node-id";

function memoryDb(): Db {
  const raw = new DatabaseSync(":memory:");
  const db: Db = {
    run: (sql, ...params: DbValue[]) => void raw.prepare(sql).run(...params),
    get: <T>(sql: string, ...params: DbValue[]) =>
      raw.prepare(sql).get(...params) as T | undefined,
    all: <T>(sql: string, ...params: DbValue[]) =>
      raw.prepare(sql).all(...params) as T[],
    transaction: (fn) => fn(),
  };
  migrate(db);
  return db;
}

describe("ensureNodeId", () => {
  it("makes a valid node id once and keeps it", () => {
    const db = memoryDb();
    const first = ensureNodeId(db, () => 0.5);
    expect(nodeId.safeParse(first).success).toBe(true);
    expect(first).toBe("phone-88888888");
    expect(ensureNodeId(db, () => 0.1)).toBe(first);
  });

  it("names a browser install with its own prefix", () => {
    const node = ensureNodeId(memoryDb(), () => 0.5, "web");
    expect(node).toBe("web-88888888");
    expect(nodeId.safeParse(node).success).toBe(true);
  });

  it("gives two installs two names", () => {
    expect(ensureNodeId(memoryDb())).not.toBe(ensureNodeId(memoryDb()));
  });
});
