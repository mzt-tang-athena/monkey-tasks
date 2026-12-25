import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  readTaskRow,
  writeCells,
  type RowId,
  type TaskRowPatch,
} from "@mzt-tang-athena/schemas";
import { openSqlite } from "@mzt-tang-athena/schemas/sqlite";
import { clockOf } from "@/lib/task-db/shared";
import { createFakeAthena, type FakeAthena } from "@/testing/fake-athena";
import { createFakeTime, type FakeTime } from "@/testing/fake-phone";
import { createSyncService } from "./service";

const TASK = "a1".repeat(10) as RowId;

const base: TaskRowPatch = { kind: "tasks", name: "Call Mum", created: "2026-12-15" };

let time: FakeTime;
let athena: FakeAthena;
let scratch: string;
let closers: (() => void)[];

function openPhone(file: string) {
  const db = openSqlite(file);
  const clock = clockOf(db, "phone", time.now);
  const service = createSyncService({
    db,
    clock,
    config: () => ({ url: "http://athena.test", token: athena.token }),
    fetch: athena.fetch,
    now: time.now,
    setTimer: time.setTimer,
  });
  const close = () => {
    service.stop();
    db.close();
  };
  closers.push(close);
  return {
    db,
    clock,
    service,
    close,
    write: (patch: TaskRowPatch) => writeCells(db, clock, "tasks", TASK, patch),
    title: () => readTaskRow(db, TASK)?.title,
  };
}

beforeEach(() => {
  time = createFakeTime();
  athena = createFakeAthena({ now: () => time.now() });
  scratch = mkdtempSync(path.join(tmpdir(), "task-db-restore-"));
  closers = [];
});

afterEach(() => {
  for (const close of closers.reverse()) {
    try {
      close();
    } catch {}
  }
  athena.close();
  rmSync(scratch, { recursive: true, force: true });
});

describe("a phone restored from a backup", () => {
  it("pulls back the edits it pushed after the backup", async () => {
    const backup = path.join(scratch, "backup.db");
    const phone = openPhone(path.join(scratch, "tasks.db"));
    phone.write({ ...base, title: "before the backup" });
    expect(await phone.service.sync()).toMatchObject({ kind: "ok" });
    phone.db.run("VACUUM INTO ?", backup);

    time.advance(1000);
    phone.write({ title: "after the backup" });
    expect(await phone.service.sync()).toMatchObject({ kind: "ok" });
    phone.close();

    const restored = openPhone(backup);
    expect(restored.title()).toBe("before the backup");
    time.advance(1000);
    expect(await restored.service.sync()).toMatchObject({ kind: "ok" });
    expect(restored.title()).toBe("after the backup");
  });

  it("names a reopened database with a node no earlier open used", () => {
    const file = path.join(scratch, "tasks.db");
    const first = openPhone(file);
    first.write({ ...base, title: "first open" });
    first.close();

    const second = openPhone(file);
    expect(second.clock.node).not.toBe(first.clock.node);
  });
});
