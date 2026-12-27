import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  Clock,
  parseStamp,
  readTaskRow,
  tickTask,
  untickTask,
  writeCells,
  type Db,
  type RowId,
  type TaskRowPatch,
} from "@mzt-tang-athena/schemas";
import { openSqlite, type SqliteDb } from "@mzt-tang-athena/schemas/sqlite";
import { createSyncService, type SyncService } from "@/lib/sync/service";
import { clockOf } from "@/lib/task-db/shared";
import { createFakeAthena, type FakeAthena } from "@/testing/fake-athena";
import { createFakeTime, type FakeTime } from "@/testing/fake-phone";

const TASK = "a1".repeat(10) as RowId;
const OTHER = "b2".repeat(10) as RowId;
const DAY = 24 * 60 * 60 * 1000;

const base: TaskRowPatch = { kind: "tasks", name: "Call Mum", created: "2026-12-15" };

type Device = {
  db: SqliteDb;
  clock: Clock;
  service: SyncService;
  skew: { ms: number };
  write(id: RowId, patch: TaskRowPatch): void;
};

let time: FakeTime;
let athena: FakeAthena;
let server: { current: FakeAthena };
let opened: { close(): void }[];
let scratch: string;

type OpenClock = (db: SqliteDb, now: () => number) => Clock;

const asTheAppOpens: OpenClock = (db, now) => clockOf(db, "phone", now);

function device(
  node: string,
  db: SqliteDb = openSqlite(":memory:"),
  openClock: OpenClock = (db, now) => new Clock(db, node, { now }),
): Device {
  const skew = { ms: 0 };
  const now = () => time.now() + skew.ms;
  const clock = openClock(db, now);
  const service = createSyncService({
    db,
    clock,
    config: () => ({ url: "http://athena.test", token: athena.token }),
    fetch: (input, init) => server.current.fetch(input, init),
    now,
    setTimer: time.setTimer,
  });
  opened.push({ close: () => service.stop() }, db);
  return {
    db,
    clock,
    service,
    skew,
    write: (id, patch) => writeCells(db, clock, "tasks", id, patch),
  };
}

function centralCount(on: FakeAthena = athena): number {
  return on.db.get<{ n: number }>("SELECT COUNT(*) AS n FROM changes")?.n ?? 0;
}

function pulls(): number {
  return athena.requests.filter((line) => line === "GET /pull").length;
}

function cursor(db: Db): string | undefined {
  return db.get<{ v: string }>("SELECT v FROM meta WHERE k='cursor'")?.v;
}

beforeEach(() => {
  time = createFakeTime();
  athena = createFakeAthena({ now: () => time.now() });
  server = { current: athena };
  opened = [];
  scratch = mkdtempSync(path.join(tmpdir(), "sync-replay-"));
});

afterEach(() => {
  for (const item of opened.reverse()) {
    try {
      item.close();
    } catch {}
  }
  athena.close();
  rmSync(scratch, { recursive: true, force: true });
});

describe("TaskSync findings, replayed on the real client and core", () => {
  it("finding-ahead-stamp-holds-back-the-batch", async () => {
    const phone = device("phone-aaaaaaaa");
    phone.write(TASK, { ...base, title: "good edit" });
    phone.skew.ms = 2 * DAY;
    time.advance(1000);
    phone.write(OTHER, { ...base, title: "edit with a clock two days ahead" });

    expect(await phone.service.sync()).toMatchObject({ kind: "ok", sent: 8 });
    expect(centralCount()).toBe(4);
    expect(phone.service.status()).toMatchObject({ unsent: 4, parked: [] });

    expect(await phone.service.sync()).toMatchObject({ kind: "ok", sent: 4 });
    expect(centralCount()).toBe(8);
    const desk = device("desk-bbbbbbbb");
    await desk.service.sync();
    expect(readTaskRow(desk.db, OTHER)?.title).toBe("edit with a clock two days ahead");
  });

  it("finding-old-server-holds-back-the-batch", async () => {
    athena.legacy = true;
    const phone = device("phone-aaaaaaaa");
    phone.write(TASK, { ...base, title: "good edit" });
    phone.skew.ms = 2 * DAY;
    time.advance(1000);
    phone.write(OTHER, { ...base, title: "edit with a clock two days ahead" });

    expect(await phone.service.sync()).toMatchObject({ kind: "failed" });
    expect(centralCount()).toBe(0);
    expect(await phone.service.sync()).toMatchObject({ kind: "ok", sent: 8 });
    expect(centralCount()).toBe(8);
  });

  it("finding-ahead-stamp-stops-the-pull", async () => {
    athena.legacy = true;
    const desk = device("desk-bbbbbbbb");
    desk.write(TASK, { ...base, title: "from the desk" });
    expect(await desk.service.sync()).toMatchObject({ kind: "ok" });

    const phone = device("phone-aaaaaaaa");
    phone.skew.ms = 2 * DAY;
    phone.write(OTHER, { ...base, title: "edit with a clock two days ahead" });
    const before = pulls();
    expect(await phone.service.sync()).toMatchObject({ kind: "failed" });
    expect(pulls()).toBe(before + 1);
    expect(readTaskRow(phone.db, TASK)?.title).toBe("from the desk");

    phone.skew.ms = 0;
    time.advance(1000);
    phone.write(OTHER, { title: "edit after the clock is fixed" });
    const newest = phone.db.get<{ stamp: string }>(
      "SELECT stamp FROM log WHERE col='title' ORDER BY stamp DESC LIMIT 1",
    )!;
    expect(parseStamp(newest.stamp).ms).toBeLessThanOrEqual(time.now() + DAY);
  });

  it("finding-newer-field-stops-the-pull", async () => {
    const desk = device("desk-bbbbbbbb");
    desk.write(TASK, { ...base, title: "from the desk" });
    await desk.service.sync();
    const newer = {
      stamp: `${String(time.now() + 1).padStart(13, "0")}-0000-desk-bbbbbbbb`,
      table: "tasks",
      row: TASK,
      column: "colour",
      value: "red",
      node: "desk-bbbbbbbb",
    };
    server.current = {
      ...athena,
      fetch: async (input, init) => {
        const reply = await athena.fetch(input, init);
        if (!input.includes("/pull")) {
          return reply;
        }
        const body = (await reply.json()) as { changes: unknown[] };
        return { ...reply, json: async () => ({ ...body, changes: [...body.changes, newer] }) };
      },
    };

    const phone = device("phone-aaaaaaaa");
    expect(await phone.service.sync()).toMatchObject({ kind: "ok" });
    expect(readTaskRow(phone.db, TASK)?.title).toBe("from the desk");
    expect(cursor(phone.db)).toBe(String(centralCount()));
    expect(phone.service.status().parked).toMatchObject([
      { source: "pull", reason: "schema", field: "colour" },
    ]);
  });

  it("finding-restored-phone-never-catches-up", async () => {
    const file = path.join(scratch, "tasks.db");
    const backupFile = path.join(scratch, "backup.db");
    const phone = device("phone", openSqlite(file), asTheAppOpens);
    phone.write(TASK, { ...base, title: "before the backup" });
    await phone.service.sync();
    phone.db.run("VACUUM INTO ?", backupFile);

    time.advance(1000);
    phone.write(TASK, { title: "after the backup" });
    expect(await phone.service.sync()).toMatchObject({ kind: "ok" });
    phone.service.stop();
    phone.db.close();

    const restored = device("phone", openSqlite(backupFile), asTheAppOpens);
    time.advance(1000);
    expect(await restored.service.sync()).toMatchObject({ kind: "ok" });
    const desk = device("desk-bbbbbbbb");
    await desk.service.sync();

    expect(readTaskRow(desk.db, TASK)?.title).toBe("after the backup");
    expect(readTaskRow(restored.db, TASK)?.title).toBe("after the backup");
    expect(restored.clock.node).not.toBe(phone.clock.node);
  });

  it("mutant-drop-clears-the-cell", async () => {
    const due = (db: Db) => db.get("SELECT due FROM tasks WHERE id=?", TASK);
    const phone = device("phone-aaaaaaaa");
    phone.write(TASK, { name: "Pay rent", created: "2026-12-15", due: "2027-01-01" });
    await phone.service.sync();
    const desk = device("desk-bbbbbbbb");
    await desk.service.sync();
    time.advance(1000);
    desk.write(TASK, { kind: "quests" });
    await desk.service.sync();
    phone.write(TASK, { due: null });
    await phone.service.sync();
    const refused = phone.service.status().parked.find((change) => change.source === "push")!;
    expect([due(phone.db), due(athena.db)]).toEqual([{ due: null }, { due: "2027-01-01" }]);

    await phone.service.settle(refused.id, "drop");
    expect(due(phone.db)).toEqual({ due: "2027-01-01" });
    expect(phone.service.status().parked).toEqual([]);
    await phone.service.sync();
    expect(readTaskRow(phone.db, TASK)).toEqual(readTaskRow(athena.db, TASK));
  });

  it("finding-server-restore-loses-pushed-edits", async () => {
    const phone = device("phone-aaaaaaaa");
    phone.write(TASK, { ...base, title: "pushed once" });
    expect(await phone.service.sync()).toMatchObject({ kind: "ok", sent: 4 });

    const restoredServer = createFakeAthena({ now: () => time.now() });
    opened.push(restoredServer);
    server.current = restoredServer;
    expect(await phone.service.sync()).toMatchObject({ kind: "ok", sent: 0 });
    const desk = device("desk-bbbbbbbb");
    await desk.service.sync();

    expect(centralCount(restoredServer)).toBe(0);
    expect(readTaskRow(desk.db, TASK)).toBeNull();
  });

  it("finding-stale-rule-change-splits-the-replicas", async () => {
    const kind = (db: Db) => readTaskRow(db, TASK)?.kind;
    const phone = device("phone-aaaaaaaa");
    phone.write(TASK, base);
    time.advance(1000);
    const desk = device("desk-bbbbbbbb");
    desk.write(TASK, { ...base, kind: "deeds", status: "active" });
    await desk.service.sync();
    await phone.service.sync();
    for (const change of phone.service.status().parked) {
      await phone.service.settle(change.id, "drop");
    }
    await phone.service.sync();
    await desk.service.sync();

    expect(phone.service.status().parked).toEqual([]);
    expect([kind(phone.db), kind(desk.db), kind(athena.db)]).toEqual(["tasks", "deeds", "deeds"]);
  });

  it("finding-untick-removes-an-edited-next", async () => {
    const phone = device("phone-aaaaaaaa");
    const desk = device("desk-bbbbbbbb");
    phone.write(TASK, { ...base, due: "2026-12-24", recurrence: "FREQ=DAILY" });
    const ticked = tickTask(phone.db, phone.clock, TASK, {
      parent: { completed: "2026-12-24" },
      successor: { due: "2026-12-25", cells: { ...base, recurrence: "FREQ=DAILY" } },
    });
    const next = ticked.nextId!;
    await phone.service.sync();
    await desk.service.sync();

    time.advance(1000);
    desk.write(next, { title: "moved to the morning" });
    await desk.service.sync();

    time.advance(1000);
    const unticked = untickTask(phone.db, phone.clock, TASK, {
      parent: { completed: null },
      nextDue: "2026-12-25",
    });
    expect(unticked.removedId).toBe(next);
    await phone.service.sync();
    await desk.service.sync();

    for (const side of [phone, desk]) {
      expect(readTaskRow(side.db, next)).toMatchObject({
        title: "moved to the morning",
        deleted: true,
      });
    }
  });
});
