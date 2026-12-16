import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import {
  Clock,
  importNotes,
  pendingChanges,
  type Db,
} from "@monkey-tasks/schemas";
import { openSqlite } from "@monkey-tasks/schemas/sqlite";
import { sampleSeed } from "@/lib/vault/sample/seed";
import { dbOps, pressCases, pressFor } from "@/testing/db-store-ops";
import { createDbTaskStore } from "./db-store";

const dir = mkdtempSync(join(tmpdir(), "db-store-kill-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const child = join(import.meta.dirname, "../../testing/db-store-kill-child.ts");
const appRoot = join(import.meta.dirname, "../../..");

function dump(db: Db): string {
  return JSON.stringify({
    tasks: db.all("SELECT * FROM tasks ORDER BY id"),
    lists: db.all("SELECT * FROM lists ORDER BY id"),
    clock: db.all("SELECT * FROM clock ORDER BY tbl, row, col"),
    log: db.all("SELECT * FROM log ORDER BY stamp, tbl, row, col"),
  });
}

async function seeded(name: string, tag: string): Promise<string> {
  const file = join(dir, `${tag}.db`);
  const op = dbOps[name];
  const db = openSqlite(file);
  const clock = new Clock(db, "phone");
  const files = Object.entries(sampleSeed(op.seeds, "2026-10-26")).map(
    ([path, text]) => ({ path, text }),
  );
  importNotes(db, clock, files);
  const store = createDbTaskStore(async () => ({ db, clock }), {
    ringsAt: () => true,
  });
  await op.prepare?.(store, db);
  db.close();
  return file;
}

describe("a killed process leaves a write whole or absent", () => {
  for (const [name, op] of Object.entries(dbOps)) {
    describe(name, () => {
      it("writes something when it finishes", async () => {
        const file = await seeded(name, name);
        const before = openSqlite(file);
        const baseline = dump(before);
        const clock = new Clock(before, "phone");
        const store = createDbTaskStore(async () => ({ db: before, clock }), {
          ringsAt: () => true,
        });
        await op.run(store, before);
        expect(dump(before)).not.toBe(baseline);
        before.close();
      });

      for (const point of op.points) {
        it(`leaves the database as it was after a kill at ${point}`, async () => {
          const file = await seeded(name, `${name}-${point}`);
          const reopened = openSqlite(file);
          const baseline = dump(reopened);
          reopened.close();
          const result = spawnSync(
            process.execPath,
            ["--import", "tsx", child, file, name, point],
            { encoding: "utf8", cwd: appRoot },
          );
          expect(result.stderr).toBe("");
          expect(result.signal).toBe("SIGKILL");
          const after = openSqlite(file);
          expect(
            after.get<{ integrity_check: string }>("PRAGMA integrity_check")
              ?.integrity_check,
          ).toBe("ok");
          expect(dump(after)).toBe(baseline);
          after.close();
        }, 30000);
      }
    });
  }
});

describe("a press killed right after its commit", () => {
  for (const [name, pressed] of Object.entries(pressCases)) {
    it(`${name} holds its end state, and a replay changes nothing`, async () => {
      const file = await seeded(name, `${name}-after-commit`);
      const before = openSqlite(file);
      const baseline = dump(before);
      const id = before.get<{ id: string }>(
        "SELECT id FROM tasks WHERE name=? AND deleted=0",
        pressed.name,
      )!.id;
      before.close();
      const result = spawnSync(
        process.execPath,
        ["--import", "tsx", child, file, name, "after-commit"],
        { encoding: "utf8", cwd: appRoot },
      );
      expect(result.stderr).toBe("");
      expect(result.signal).toBe("SIGKILL");

      const after = openSqlite(file);
      const landed = dump(after);
      expect(landed).not.toBe(baseline);
      const pending = pendingChanges(after).length;
      const clock = new Clock(after, "phone");
      const store = createDbTaskStore(async () => ({ db: after, clock }), {
        ringsAt: () => true,
      });
      await store.press(pressFor(id, pressed));
      expect(dump(after)).toBe(landed);
      expect(pendingChanges(after)).toHaveLength(pending);
      after.close();
    }, 30000);
  }
});
