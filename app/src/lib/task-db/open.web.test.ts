import {
  applyPull,
  Clock,
  formatStamp,
  writeCells,
  type Change,
  type Db,
  type PullResponse,
  type RowId,
} from "@mzt-tang-athena/schemas";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { openSqlite } from "@mzt-tang-athena/schemas/sqlite";
import {
  DatabaseLock,
  DatabaseWorker,
  stubDatabaseWorker,
  wasmUrl,
} from "@/testing/database-worker";
import { FakeBrowserStorage } from "@/testing/fake-browser-storage";

const POOL = 6;
const STORAGE_PAGE = 4096;

const world = { storage: new FakeBrowserStorage(), migrateFails: false };

vi.mock("expo-sqlite-web/wa-sqlite/wa-sqlite.wasm", () => ({ default: wasmUrl() }));


vi.mock("@mzt-tang-athena/schemas", async (original) => {
  const real = await original<typeof import("@mzt-tang-athena/schemas")>();
  return {
    ...real,
    migrate: (db: Db) => {
      if (world.migrateFails) {
        throw new Error("migration failed");
      }
      real.migrate(db);
    },
  };
});

const DESK = "desk-bbbbbbbb";
const NOW = Date.UTC(2026, 11, 28);

function feed(tasks: number, from = 0): Change[] {
  return Array.from({ length: tasks }, (_, at) => {
    const cells = {
      name: `task ${from + at}`,
      title: `Tāima ${from + at}`,
      created: "2026-12-01",
      body: "A made-up note\n",
    };
    return Object.entries(cells).map(([column, value], cell) => ({
      stamp: formatStamp({ ms: NOW - 1000 + from + at, counter: cell, node: DESK }),
      table: "tasks" as const,
      row: (from + at).toString(16).padStart(20, "0"),
      column,
      value,
      node: DESK,
    }));
  }).flat() as Change[];
}

function reply(changes: Change[], seq = changes.length): PullResponse {
  return { changes, seq, now: NOW } as PullResponse;
}

function contents(db: Db) {
  const tables = db.all<{ name: string }>(
    "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'",
  );
  return Object.fromEntries(
    tables.map(({ name }) => [name, db.all(`SELECT * FROM "${name}" ORDER BY 1,2`)]),
  );
}

async function openPage() {
  const page = await import("./open.web");
  await page.prepareTaskDb();
  return { ...page, db: page.openTaskDb(), worker: DatabaseWorker.opened[0] };
}

beforeEach(() => {
  world.migrateFails = false;
  vi.restoreAllMocks();
  vi.stubGlobal("crossOriginIsolated", true);
  newBrowser();
});

function newBrowser() {
  vi.resetModules();
  world.storage = new FakeBrowserStorage();
  stubDatabaseWorker();
  world.storage.install();
}

describe("the browser's task database", () => {
  it("refuses a page that is not cross-origin isolated, and says why", async () => {
    vi.stubGlobal("crossOriginIsolated", false);
    const { prepareTaskDb, NOT_ISOLATED } = await import("./open.web");
    await expect(prepareTaskDb()).rejects.toThrow(NOT_ISOLATED);
    expect(DatabaseWorker.opened).toHaveLength(0);
  });

  it("is not open for a synchronous caller until prepared", async () => {
    const { openTaskDb, prepareTaskDb } = await import("./open.web");
    expect(() => openTaskDb()).toThrow("still opening");
    await prepareTaskDb();
    expect(() => openTaskDb()).not.toThrow();
  });

  it("opens once however many callers wait", async () => {
    const { prepareTaskDb } = await import("./open.web");
    await Promise.all([prepareTaskDb(), prepareTaskDb()]);
    await prepareTaskDb();
    const [worker, ...others] = DatabaseWorker.opened;
    expect(others).toHaveLength(0);
    expect(worker.asked.filter((type) => type === "open")).toHaveLength(1);
  });

  it("waits for a page that has just gone to let go of the files", async () => {
    const letGo = DatabaseLock.holdUntilLetGo();
    const { openTaskDb, prepareTaskDb } = await import("./open.web");
    const ready = prepareTaskDb();
    await vi.waitFor(() => expect(DatabaseLock.asked).toBe(1));
    expect(world.storage.held.size).toBe(0);
    letGo();
    await ready;
    expect(openTaskDb().get("SELECT 1 AS one")).toEqual({ one: 1 });
  });

  it("says so when another tab holds the file, and opens once it is free", async () => {
    await openPage();
    vi.resetModules();
    stubDatabaseWorker();
    world.storage.install();
    const { openTaskDb, prepareTaskDb, OPEN_ELSEWHERE } = await import("./open.web");
    await expect(prepareTaskDb()).rejects.toThrow(OPEN_ELSEWHERE);
    world.storage.held.clear();
    await prepareTaskDb();
    expect(openTaskDb().get("SELECT 1 AS one")).toEqual({ one: 1 });
  });
});

describe("a browser database that opened but could not migrate", () => {
  it("opens on the next try, with the files it already holds", async () => {
    world.migrateFails = true;
    const { openTaskDb, prepareTaskDb } = await import("./open.web");
    await expect(prepareTaskDb()).rejects.toThrow("migration failed");
    expect(() => openTaskDb()).toThrow("still opening");
    world.migrateFails = false;
    await prepareTaskDb();
    expect(openTaskDb().get("SELECT COUNT(*) AS n FROM tasks")).toEqual({ n: 0 });
    expect(world.storage.held.size).toBe(POOL);
  });
});

describe("a statement on the browser's task database", () => {
  it("gives back each value as it went in", async () => {
    const { db } = await openPage();
    db.run("CREATE TABLE kept(at INTEGER, v)");
    const values = [
      null, 0, -1, 2 ** 31, -(2 ** 31) - 1, Number.MAX_SAFE_INTEGER,
      Number.MIN_SAFE_INTEGER, 0.1, -1.5e300, "", "Tāima 🐒", "\ufeffmark", "a\0b",
      "x".repeat(3_000_000),
    ];
    values.forEach((value, at) => db.run("INSERT INTO kept VALUES(?,?)", at, value));
    const kept = db.all<{ v: unknown }>("SELECT v FROM kept ORDER BY at");
    expect(kept.every(({ v }, at) => Object.is(v, values[at]))).toBe(true);
    expect(kept).toHaveLength(values.length);
  });

  it("says undefined for a missing row and [] for none", async () => {
    const { db } = await openPage();
    expect(db.get("SELECT v FROM meta WHERE k=?", "nothing")).toBeUndefined();
    expect(db.all("SELECT v FROM meta WHERE k=?", "nothing")).toEqual([]);
  });

  it("names what SQLite refused, then runs the same statement again", async () => {
    const { db } = await openPage();
    db.run("CREATE TABLE once(v PRIMARY KEY)");
    db.run("INSERT INTO once VALUES(?)", "a");
    expect(() => db.run("INSERT INTO once VALUES(?)", "a")).toThrow(
      "UNIQUE constraint failed: once.v",
    );
    db.run("INSERT INTO once VALUES(?)", "b");
    expect(db.all("SELECT v FROM once ORDER BY v")).toEqual([{ v: "a" }, { v: "b" }]);
    expect(() => db.run("INSERT INTO nowhere VALUES(1)")).toThrow(
      "no such table: nowhere",
    );
  });

  it("reads a table's new columns with a statement it ran before", async () => {
    const { db } = await openPage();
    db.run("CREATE TABLE grows(a)");
    db.run("INSERT INTO grows VALUES(1)");
    expect(db.get("SELECT * FROM grows")).toEqual({ a: 1 });
    db.run("ALTER TABLE grows ADD COLUMN b DEFAULT 2");
    expect(db.get("SELECT * FROM grows")).toEqual({ a: 1, b: 2 });
  });

  it("says so when a transaction cannot commit, and keeps none of it", async () => {
    const { db } = await openPage();
    db.run("PRAGMA foreign_keys=ON");
    db.run("CREATE TABLE parents(id PRIMARY KEY)");
    db.run(
      "CREATE TABLE children(parent REFERENCES parents DEFERRABLE INITIALLY DEFERRED)",
    );
    expect(() =>
      db.transaction(() => db.run("INSERT INTO children VALUES('nobody')")),
    ).toThrow("FOREIGN KEY constraint failed");
    expect(db.all("SELECT * FROM children")).toEqual([]);
  });

  it("takes back a transaction that throws", async () => {
    const { db } = await openPage();
    expect(() =>
      db.transaction(() => {
        db.run("INSERT INTO meta(k,v) VALUES('half','1')");
        throw new Error("stop");
      }),
    ).toThrow("stop");
    expect(db.get("SELECT v FROM meta WHERE k='half'")).toBeUndefined();
    db.transaction(() => db.run("INSERT INTO meta(k,v) VALUES('whole','1')"));
    expect(db.get("SELECT v FROM meta WHERE k='whole'")).toEqual({ v: "1" });
  });
});

describe("a pull on the browser's task database", () => {
  it("lands in the worker without one call that stops the page", async () => {
    const { landPull, openTaskClock, worker } = await openPage();
    openTaskClock();
    worker.asked = [];
    const during: string[] = [];
    const landing = landPull(reply(feed(100)));
    during.push(...worker.asked);
    await landing;
    expect(during).toEqual(["land"]);
    expect(worker.asked).toEqual(["land", "getFirstSync"]);
  });

  it("leaves the same rows, stamps and clock as a pull on the phone", async () => {
    vi.spyOn(Date, "now").mockReturnValue(NOW + 5000);
    const { db, landPull, openTaskClock } = await openPage();
    const phone = openSqlite(":memory:");
    const clock = new Clock(phone, openTaskClock().node, { now: Date.now });
    const row = "00000000000000000001" as RowId;
    const mine = {
      kind: "tasks" as const,
      name: "mine",
      created: "2026-12-28",
      title: "Mine",
    };
    writeCells(phone, clock, "tasks", row, mine);
    writeCells(db, openTaskClock(), "tasks", row, mine);
    const unreadable = { ...feed(1, 7)[0], column: "colour", value: "red" } as Change;
    for (const page of [
      reply(feed(3)),
      reply([...feed(4, 2), unreadable], 40),
      reply(feed(3), 40),
    ]) {
      applyPull(phone, clock, page);
      await landPull(page);
    }
    writeCells(phone, clock, "tasks", row, { title: "Later" });
    writeCells(db, openTaskClock(), "tasks", row, { title: "Later" });
    expect(Object.keys(contents(phone)).length).toBeGreaterThan(3);
    expect(contents(db)).toEqual(contents(phone));
  });

  it("stamps a later write after a pull from a device that runs ahead", async () => {
    vi.spyOn(Date, "now").mockReturnValue(NOW);
    const { db, landPull, openTaskClock } = await openPage();
    openTaskClock();
    const ahead = feed(1).map((change, counter) => ({
      ...change,
      stamp: formatStamp({ ms: NOW + 60_000, counter, node: DESK }),
    }));
    await landPull(reply(ahead));
    const row = "00000000000000000000" as RowId;
    writeCells(db, openTaskClock(), "tasks", row, { title: "Mine" });
    expect(db.get("SELECT title FROM tasks")).toEqual({ title: "Mine" });
  });

  it("is told to the page's listeners once it has landed", async () => {
    const { db, landPull, onTaskDbCommit } = await openPage();
    const heard: unknown[] = [];
    onTaskDbCommit(() => heard.push(db.get("SELECT v FROM meta WHERE k='cursor'")));
    await landPull(reply(feed(1), 4));
    expect(heard).toEqual([{ v: "4" }]);
  });

  it("leaves nothing behind when it fails, and the next one lands", async () => {
    const { db, landPull, openTaskClock, prepareTaskDb } = await openPage();
    openTaskClock();
    db.run(
      "CREATE TRIGGER broken BEFORE INSERT ON tasks WHEN NEW.id LIKE '%2' BEGIN SELECT RAISE(ABORT,'refused here'); END",
    );
    await expect(landPull(reply(feed(4)))).rejects.toThrow("refused here");
    await prepareTaskDb();
    expect(db.get("SELECT COUNT(*) AS n FROM tasks")).toEqual({ n: 0 });
    expect(db.get("SELECT v FROM meta WHERE k='cursor'")).toBeUndefined();
    expect(db.get("SELECT v FROM meta WHERE k='seen'")).toBeUndefined();
    expect(openTaskClock().lastSeen).toBeNull();
    db.run("DROP TRIGGER broken");
    await landPull(reply(feed(4)));
    expect(db.get("SELECT COUNT(*) AS n FROM tasks")).toEqual({ n: 4 });
  });

  it("holds back whoever waits for the database until it has landed", async () => {
    const { landPull, prepareTaskDb, taskDbIsBusy, worker } = await openPage();
    worker.holdLandings = true;
    const landing = landPull(reply(feed(1)));
    let ready = false;
    const waiting = prepareTaskDb().then(() => (ready = true));
    await new Promise((resolve) => setImmediate(resolve));
    expect([taskDbIsBusy(), ready]).toEqual([true, false]);
    worker.land();
    await Promise.all([landing, waiting]);
    expect(taskDbIsBusy()).toBe(false);
  });

  it("keeps a worker that landed a page in time", async () => {
    const { landPull, openTaskClock, worker } = await openPage();
    openTaskClock();
    vi.useFakeTimers();
    try {
      await landPull(reply(feed(1)));
      await vi.advanceTimersByTimeAsync(60_000);
      expect(worker.terminate).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it("gives up on a worker that takes a minute over one page", async () => {
    const { landPull, openTaskClock, prepareTaskDb, worker } = await openPage();
    const { WORKER_NOT_ANSWERING } = await import("./worker-channel");
    openTaskClock();
    worker.holdLandings = true;
    vi.useFakeTimers();
    try {
      const landing = landPull(reply(feed(1)));
      const failed = expect(landing).rejects.toThrow(WORKER_NOT_ANSWERING);
      await vi.advanceTimersByTimeAsync(59_999);
      expect(worker.terminate).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1);
      await failed;
      expect(worker.terminate).toHaveBeenCalledOnce();
      await prepareTaskDb();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("a browser whose storage is full", () => {
  const FULL = "database or disk is full";
  const TASK = "00000000000000000001" as RowId;
  const next = reply(feed(120, 20), 640);

  async function pageWithAnUnsentEdit() {
    vi.spyOn(Date, "now").mockReturnValue(NOW + 5000);
    const page = await openPage();
    await page.landPull(reply(feed(40)));
    writeCells(page.db, page.openTaskClock(), "tasks", TASK, { title: "Mine, unsent" });
    return page;
  }

  it("takes a pull whole or not at all, with any amount of room left", async () => {
    const { db, landPull } = await pageWithAnUnsentEdit();
    const before = contents(db);
    const outcomes: string[] = [];
    for (let left = 0; outcomes.at(-1) !== "landed"; left += STORAGE_PAGE) {
      world.storage.room = left;
      outcomes.push(
        await landPull(next).then(
          () => "landed",
          (error: Error) => error.message,
        ),
      );
      if (outcomes.at(-1) !== "landed") {
        expect(outcomes.at(-1)).toContain(FULL);
        expect(contents(db)).toEqual(before);
      }
    }
    expect(outcomes.length).toBeGreaterThan(10);
    expect(db.all("SELECT val FROM log WHERE pushed=0")).toEqual([
      { val: JSON.stringify("Mine, unsent") },
    ]);
    expect(db.get("PRAGMA integrity_check")).toEqual({ integrity_check: "ok" });
  });

  it("ends with what a browser that never filled up holds", async () => {
    const roomy = await pageWithAnUnsentEdit();
    await roomy.landPull(next);
    const expected = contents(roomy.db);
    newBrowser();
    const { db, landPull, openTaskClock } = await pageWithAnUnsentEdit();
    world.storage.room = STORAGE_PAGE;
    await expect(landPull(next)).rejects.toThrow(FULL);
    expect(() =>
      writeCells(db, openTaskClock(), "tasks", TASK, { body: "x".repeat(100_000) }),
    ).toThrow(FULL);
    world.storage.room = Infinity;
    await landPull(next);
    const named = (tables: object) =>
      JSON.parse(JSON.stringify(tables).replace(/web-[0-9a-z]{8}/g, "this-browser"));
    expect(named(contents(db))).toEqual(named(expected));
  });

  it("reads the clock again after a write that did not fit", async () => {
    const { db, openTaskClock } = await pageWithAnUnsentEdit();
    const saved = db.get("SELECT v FROM meta WHERE k='offset'");
    const offset = openTaskClock().offset;
    world.storage.room = 0;
    expect(() =>
      db.transaction(() => {
        openTaskClock().observeServerTime(NOW + 60_000);
        db.run("INSERT INTO meta(k,v) VALUES('big',?)", "x".repeat(100_000));
      }),
    ).toThrow(FULL);
    expect(db.get("SELECT v FROM meta WHERE k='offset'")).toEqual(saved);
    expect(openTaskClock().offset).toBe(offset);
  });

  it("opens in the same page once there is room for its first files", async () => {
    world.storage.room = 2 * STORAGE_PAGE;
    const { openTaskDb, prepareTaskDb } = await import("./open.web");
    await expect(prepareTaskDb()).rejects.toThrow(FULL);
    expect(world.storage.held.size).toBe(0);
    world.storage.room = Infinity;
    await prepareTaskDb();
    expect(openTaskDb().get("SELECT COUNT(*) AS n FROM tasks")).toEqual({ n: 0 });
  });
});
