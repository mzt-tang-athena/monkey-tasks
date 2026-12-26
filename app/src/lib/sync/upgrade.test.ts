import { copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { migrate, recordPush, type Db, type RowId } from "@mzt-tang-athena/schemas";
import { openSqlite } from "@mzt-tang-athena/schemas/sqlite";
import { dbFromExpo, OPEN_PRAGMAS, type ExpoHandle } from "@/lib/task-db/driver";
import { clockOf } from "@/lib/task-db/shared";
import { expoHandle } from "@/testing/expo-handle";
import { createFakeAthena, type FakeAthena } from "@/testing/fake-athena";
import { createFakeTime } from "@/testing/fake-phone";
import { PULL_PAGE } from "./engine";
import { createSyncService } from "./service";

const row = (pair: string) => pair.repeat(10) as RowId;
const WATER_PLANTS = row("a1");
const PAY_RENT = row("b2");
const PAINT_THE_FENCE = row("c3");
const CALL_MUM = row("d4");
const BOOK_FLIGHTS = row("e5");
const BUY_MILK = row("f6");

const AFTER_THE_DUMPS = 1_800_000_100_000;
const CURRENT_VERSION = 4;

const colourDroppedBeforeTheUpgrade = {
  stamp: "1800000005000-0000-desk-bbbbbbbb",
  table: "tasks",
  row: BUY_MILK,
  column: "colour",
  value: "red",
  node: "desk-bbbbbbbb",
};

type OldApp = "0.13.0" | "0.10.0";

let scratch: string;
let closers: (() => void)[];
let dropPull: () => boolean;

function oldDatabase(who: "phone" | "athena", made: OldApp): string {
  const dump = new URL(`../../testing/old-databases/${who}-${made}.sql`, import.meta.url);
  const file = path.join(scratch, `${who}-${made}.db`);
  const { handle, raw } = expoHandle(file);
  handle.execSync(OPEN_PRAGMAS);
  handle.execSync(readFileSync(dump, "utf8"));
  raw.close();
  return file;
}

function openAsTheApp(file: string, watch: (handle: ExpoHandle) => ExpoHandle = (h) => h): Db {
  const { handle, raw } = expoHandle(file);
  closers.push(() => raw.close());
  const watched = watch(handle);
  watched.execSync(OPEN_PRAGMAS);
  return dbFromExpo(watched);
}

function rows(db: Db, table: string, columns: string): unknown[] {
  const there = db.get("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?", table);
  return there === undefined ? [] : db.all(`SELECT ${columns} FROM ${table} ORDER BY 1,2,3,4`);
}

function whatTheUserHas(db: Db) {
  return {
    items: rows(db, "tasks", "id,kind,name,title,status,due,created,deleted"),
    stamps: rows(db, "clock", "tbl,row,col,stamp"),
    log: rows(db, "log", "stamp,tbl,row,col,val,node,pushed"),
    heldBack: rows(db, "rejected", "id,source,change,reason,message"),
    dropped: rows(db, "dropped", "change_key,1,1,1"),
  };
}

function versionOf(db: Db): number {
  return Number(db.get<{ v: string }>("SELECT v FROM meta WHERE k='schema_version'")?.v);
}

function copyTheFilesAKillLeaves(from: string, to: string): void {
  copyFileSync(from, to);
  if (existsSync(`${from}-wal`)) {
    copyFileSync(`${from}-wal`, `${to}-wal`);
  }
}

beforeEach(() => {
  scratch = mkdtempSync(path.join(tmpdir(), "task-db-upgrade-"));
  closers = [];
  dropPull = () => false;
});

afterEach(() => {
  for (const close of closers.reverse()) {
    close();
  }
  rmSync(scratch, { recursive: true, force: true });
});

describe.each([
  { made: "0.13.0", version: 3, unsent: 5, heldBack: 3, dropped: 1, killedAt: [3, 4] },
  { made: "0.10.0", version: 1, unsent: 5, heldBack: 0, dropped: 0, killedAt: [1, 2, 3, 4] },
] as const)("a database the app made on schemas $made", (old) => {
  it("keeps each unsent, held back and dropped change through the upgrade", () => {
    const db = openAsTheApp(oldDatabase("phone", old.made));
    expect(versionOf(db)).toBe(old.version);
    const before = whatTheUserHas(db);
    expect(before.log.filter((entry) => (entry as { pushed: number }).pushed === 0)).toHaveLength(
      old.unsent,
    );
    expect(before.heldBack).toHaveLength(old.heldBack);
    expect(before.dropped).toHaveLength(old.dropped);

    migrate(db);

    expect(versionOf(db)).toBe(CURRENT_VERSION);
    expect(whatTheUserHas(db)).toEqual(before);
  });

  it("loses nothing when a kill lands before or after any step of the upgrade", () => {
    const file = oldDatabase("phone", old.made);
    const before = whatTheUserHas(openAsTheApp(file));
    const kills: string[] = [];
    const kill = () => {
      const left = path.join(scratch, `killed-${kills.length}.db`);
      copyTheFilesAKillLeaves(file, left);
      kills.push(left);
    };
    const upgrading = openAsTheApp(file, (handle) => ({
      ...handle,
      execSync: (source) => {
        kill();
        handle.execSync(source);
      },
      runSync: (source, ...params) => {
        kill();
        return handle.runSync(source, ...params);
      },
    }));
    migrate(upgrading);
    kill();

    const versions = new Set<number>();
    for (const left of kills) {
      const reopened = openAsTheApp(left);
      versions.add(versionOf(reopened));
      migrate(reopened);
      expect(versionOf(reopened)).toBe(CURRENT_VERSION);
      expect(whatTheUserHas(reopened)).toEqual(before);
    }
    expect([...versions]).toEqual(old.killedAt);
  });

  it("pulls everything once from a server on 0.11, then sends what waited", async () => {
    const { db, athena, service } = upgraded(old.made);
    const cursor = () => db.get<{ v: string }>("SELECT v FROM meta WHERE k='cursor'")?.v;
    const heldBack = service.status().parked;
    expect(cursor()).toBeUndefined();

    const outcome = await service.sync();

    const feed = athena.db.get<{ n: number }>("SELECT COUNT(*) AS n FROM changes")!.n;
    expect(outcome).toEqual({ kind: "ok", sent: old.unsent, received: feed });
    expect(cursor()).toBe(String(feed));
    expect(service.status()).toMatchObject({ unsent: 0, error: null });
    expect(service.status().parked).toEqual(heldBack);
    for (const side of [db, athena.db]) {
      expect(
        side.all("SELECT id,title FROM tasks WHERE id IN (?,?) ORDER BY id", CALL_MUM, BOOK_FLIGHTS),
      ).toEqual([
        { id: CALL_MUM, title: "Call Mum tonight" },
        { id: BOOK_FLIGHTS, title: "Book flights" },
      ]);
    }
    expect(await service.sync()).toEqual({ kind: "ok", sent: 0, received: 0 });
  });
});

describe("an upgraded phone on a feed longer than one page", () => {
  const desk = (title: string, at: number) => ({
    stamp: `${AFTER_THE_DUMPS + at}-0000-desk-bbbbbbbb`,
    table: "tasks",
    row: CALL_MUM,
    column: "title",
    value: title,
    node: "desk-bbbbbbbb",
  });

  it("reaches the newest change in one sync", async () => {
    const { db, athena, service } = upgraded("0.13.0");
    const edits = Array.from({ length: PULL_PAGE }, (_, at) => desk(`edit ${at}`, at));
    recordPush(athena.db, edits, { now: athena.now });
    await service.sync();
    expect(db.get("SELECT title FROM tasks WHERE id=?", CALL_MUM)).toEqual({
      title: `edit ${PULL_PAGE - 1}`,
    });
    expect(athena.requests).toEqual(["POST /push", "GET /pull", "GET /pull"]);
  });

  it("keeps the first page and the place it reached when the second fails", async () => {
    const { db, athena, service } = upgraded("0.13.0");
    recordPush(
      athena.db,
      Array.from({ length: PULL_PAGE }, (_, at) => desk(`edit ${at}`, at)),
      { now: athena.now },
    );
    const cursor = () => Number(db.get<{ v: string }>("SELECT v FROM meta WHERE k='cursor'")?.v);
    let pulls = 0;
    dropPull = () => ++pulls === 2;
    expect(await service.sync()).toMatchObject({ kind: "failed" });
    expect(cursor()).toBe(PULL_PAGE);
    dropPull = () => false;
    expect(await service.sync()).toMatchObject({ kind: "ok" });
    expect(db.get("SELECT title FROM tasks WHERE id=?", CALL_MUM)).toEqual({
      title: `edit ${PULL_PAGE - 1}`,
    });
  });
});

describe("a database 0.13.0 left with a blanked cell", () => {
  it("gets the server's value back with the first sync", async () => {
    const { db, athena, service } = upgraded("0.13.0");
    const due = (side: Db) => side.get("SELECT due FROM tasks WHERE id=?", PAY_RENT);
    expect([due(db), due(athena.db)]).toEqual([{ due: null }, { due: "2027-01-01" }]);
    await service.sync();
    expect(due(db)).toEqual({ due: "2027-01-01" });
  });
});

describe("a change settled after the upgrade", () => {
  it("goes back to this phone's own sent value before any sync", async () => {
    const { db, athena, service } = upgraded("0.13.0");
    const due = (side: Db) => side.get("SELECT due FROM tasks WHERE id=?", WATER_PLANTS);
    expect(due(db)).toEqual({ due: null });
    const refused = service
      .status()
      .parked.find((entry) => entry.source === "push" && entry.item === "Water plants")!;

    athena.offline = true;
    await service.settle(refused.id, "drop");

    expect(due(db)).toEqual({ due: "2027-01-01" });
    expect(due(db)).toEqual(due(athena.db));
  });

  it("goes back to the server's value offline, whoever wrote it, once synced", async () => {
    const { db, athena, service } = upgraded("0.13.0");
    await service.sync();
    athena.offline = true;
    const heldBackPush = (item: string) =>
      service.status().parked.find((entry) => entry.source === "push" && entry.item === item)!.id;

    await service.settle(heldBackPush("Water plants"), "drop");
    await service.settle(heldBackPush("Paint the fence"), "drop");

    const items = "SELECT kind,status,due FROM tasks WHERE id IN (?,?) ORDER BY id";
    const phone = db.all(items, WATER_PLANTS, PAINT_THE_FENCE);
    expect(phone).toEqual([
      { kind: "quests", status: null, due: "2027-01-01" },
      { kind: "deeds", status: "active", due: null },
    ]);
    expect(phone).toEqual(athena.db.all(items, WATER_PLANTS, PAINT_THE_FENCE));
    expect(service.status().parked).toEqual([]);
  });

  it("stays dropped when the full pull sends it again", async () => {
    const { athena, service } = upgraded("0.13.0");
    athena.unreadable = [colourDroppedBeforeTheUpgrade];
    const fields = () => service.status().parked.map((entry) => entry.field);
    const before = fields();
    expect(await service.sync()).toMatchObject({ kind: "ok" });
    expect(fields()).toEqual(before);
  });
});

function upgraded(made: OldApp) {
  const db = openAsTheApp(oldDatabase("phone", made));
  migrate(db);
  const time = createFakeTime(AFTER_THE_DUMPS);
  const athena: FakeAthena = createFakeAthena({
    now: time.now,
    db: openSqlite(oldDatabase("athena", made)),
  });
  athena.legacy = true;
  const service = createSyncService({
    db,
    clock: clockOf(db, "phone", time.now),
    config: () => ({ url: "http://athena.test", token: athena.token }),
    fetch: async (input, init) => {
      if (init.method === "GET" && dropPull()) {
        throw new TypeError("Network request failed");
      }
      return athena.fetch(input, init);
    },
    now: time.now,
    setTimer: time.setTimer,
  });
  closers.push(() => {
    service.stop();
    athena.close();
  });
  return { db, athena, service };
}
