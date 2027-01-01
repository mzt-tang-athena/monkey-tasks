import {
  Clock,
  formatStamp,
  migrate,
  writeCells,
  type Change,
  type Db,
  type PullResponse,
  type RowId,
} from "@mzt-tang-athena/schemas";
import { Factory } from "expo-sqlite-web/wa-sqlite/sqlite-api";
import startSqlite from "expo-sqlite-web/wa-sqlite/wa-sqlite";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { wasmUrl } from "@/testing/database-worker";
import { FakeBrowserStorage } from "@/testing/fake-browser-storage";
import { BrowserFiles } from "./browser-files";
import { dbFromExpo, WEB_PRAGMAS } from "./driver";
import { land } from "./landing";
import { wasmHandle } from "./wasm-handle";

const NOW = Date.UTC(2026, 11, 28);
const NODE = "web-aaaaaaaa";
const DESK = "desk-bbbbbbbb";
const TASK = "00000000000000000001" as RowId;

const FAILURES = [
  ["once", (change: number, first: number) => change === first],
  ["from then on", (change: number, first: number) => change >= first],
  [
    "until room comes back",
    (change: number, first: number) => change >= first && change < first + 5,
  ],
] as const;

const wasm = await startSqlite({ locateFile: () => wasmUrl() });
const api = Factory(wasm);
let visits = 0;
let storage = new FakeBrowserStorage();

function newBrowser(files = new FakeBrowserStorage()) {
  storage = files.copy();
  storage.install();
}

async function connect() {
  const folder = `visit-${++visits}`;
  storage.held.clear();
  api.vfs_register(await BrowserFiles.open(folder, wasm), false);
  const pointer = await api.open_v2("./tasks.db", undefined, folder);
  const bytes = () => Buffer.from(api.serialize(pointer, "main"));
  return { ...wasmHandle(wasm, pointer), bytes };
}

function prepare(handle: Awaited<ReturnType<typeof connect>>) {
  handle.execSync(WEB_PRAGMAS);
  const db = dbFromExpo(handle);
  migrate(db);
  return { ...db, bytes: handle.bytes };
}

const visit = async () => prepare(await connect());

async function savedBrowser() {
  newBrowser();
  pull(await visit(), 0, 35);
  return storage;
}

async function visitAndCommitFiveTimes() {
  const db = await visit();
  for (let at = 35; at < 40; at++) {
    pull(db, at, 1);
  }
  return db;
}

function pull(db: Db, from: number, count: number) {
  const changes = Array.from({ length: count }, (_, at) => ({
    stamp: formatStamp({ ms: NOW - 1000 + from + at, counter: 0, node: DESK }),
    table: "tasks",
    row: (from + at).toString(16).padStart(20, "0"),
    column: "title",
    value: `Made-up task ${from + at}`,
    node: DESK,
  })) as Change[];
  const reply = { changes, seq: from + count, now: NOW } as PullResponse;
  land(db, { reply, node: NODE, now: NOW });
}

function save(db: Db, title: string) {
  writeCells(db, new Clock(db, NODE, { now: () => NOW }), "tasks", TASK, { title });
}

async function rows(bytes: Buffer) {
  const pointer = await api.open_v2(":memory:");
  api.deserialize(pointer, "main", bytes);
  const db = dbFromExpo(wasmHandle(wasm, pointer));
  const tables = db.all<{ name: string }>(
    "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'",
  );
  return Object.fromEntries(
    tables.map(({ name }) => [name, db.all(`SELECT * FROM "${name}"`)]),
  );
}

async function expectSameRows(found: Buffer, expected: Buffer, step: string) {
  if (!found.equals(expected)) {
    expect(await rows(found).catch(String), step).toEqual(await rows(expected));
  }
}

function schema(db: Db) {
  return {
    version: db.get("SELECT v FROM meta WHERE k='schema_version'"),
    made: db.all(
      "SELECT name, sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_stat%' ORDER BY name",
    ),
  };
}

async function worked(work: () => unknown): Promise<boolean> {
  try {
    await work();
    return true;
  } catch {
    return false;
  }
}

async function failEachChangeInTurn(
  fails: (change: number, first: number) => boolean,
  files: FakeBrowserStorage,
  scenario: (step: string, startFailing: () => void, stopFailing: () => void) => unknown,
): Promise<number> {
  let step = 0;
  let reached = true;
  while (reached) {
    step++;
    newBrowser(files);
    let first = Infinity;
    await scenario(
      `failing change ${step}`,
      () => {
        first = storage.changes + step;
        storage.fails = (change) => fails(change, first);
      },
      () => {
        reached = storage.changes >= first;
        storage.fails = () => false;
      },
    );
  }
  return step;
}

beforeEach(() => {
  vi.spyOn(console, "error").mockReturnValue(undefined);
  vi.spyOn(console, "warn").mockReturnValue(undefined);
});

describe("a commit whose last file change the browser refuses", () => {
  it("does not come back over newer tasks after a reload", async () => {
    newBrowser();
    const db = await visit();
    pull(db, 0, 40);
    const start = storage.changes;
    pull(db, 40, 40);
    const last = storage.changes - start;
    newBrowser();
    const page = await visit();
    pull(page, 0, 40);
    const refused = storage.changes + last;
    storage.fails = (change) => change > refused - 5 && change <= refused;
    await worked(() => pull(page, 40, 40));
    storage.fails = () => false;
    pull(page, 40, 40);
    const count = "SELECT COUNT(*) AS n FROM tasks";
    expect(page.get(count)).toEqual({ n: 80 });
    expect((await visit()).get(count)).toEqual({ n: 80 });
  });
});

describe("a file change that fails with room to spare", () => {
  it("does not blame a full disk, and the next pull lands", async () => {
    newBrowser();
    const db = await visit();
    storage.failure = "InvalidStateError";
    storage.fails = () => true;
    expect(() => pull(db, 0, 40)).toThrow("disk I/O error");
    storage.fails = () => false;
    pull(db, 0, 40);
    expect((await visit()).get("SELECT COUNT(*) AS n FROM tasks")).toEqual({ n: 40 });
  });
});

describe.each(FAILURES)("a browser that refuses a file change %s", (_, fails) => {
  it("still holds after a reload what the page held", async () => {
    const files = await savedBrowser();
    const steps = await failEachChangeInTurn(fails, files, async (step, start, stop) => {
      const db = await visitAndCommitFiveTimes();
      save(db, "Mine, unsent");
      const before = db.bytes();
      start();
      const landed = await worked(() => pull(db, 40, 40));
      const saved = await worked(() => save(db, "Saved while full"));
      stop();
      if (!landed && !saved) {
        await expectSameRows(db.bytes(), before, step);
      }
      pull(db, 40, 40);
      save(db, "Saved with room");
      const held = db.bytes();
      const reloaded = await visit();
      await expectSameRows(reloaded.bytes(), held, step);
      expect(reloaded.get("PRAGMA integrity_check"), step).toEqual({
        integrity_check: "ok",
      });
    });
    expect(steps).toBeGreaterThan(20);
  });

  it("stays sound when one Save follows the failed pull", async () => {
    const files = await savedBrowser();
    await failEachChangeInTurn(fails, files, async (step, start, stop) => {
      const db = await visitAndCommitFiveTimes();
      start();
      await worked(() => pull(db, 40, 40));
      stop();
      save(db, "Saved with room");
      const held = db.bytes();
      const reloaded = await visit();
      expect(reloaded.get("PRAGMA integrity_check"), step).toEqual({
        integrity_check: "ok",
      });
      await expectSameRows(reloaded.bytes(), held, step);
    });
  });

  it("opens in the same page and after a reload, once it takes changes", async () => {
    newBrowser();
    const finished = schema(await visit());
    expect(finished.version).toEqual({ v: "4" });
    const empty = new FakeBrowserStorage();
    const steps = await failEachChangeInTurn(fails, empty, async (step, start, stop) => {
      start();
      let handle: Awaited<ReturnType<typeof connect>> | undefined;
      await worked(async () => prepare((handle = await connect())));
      stop();
      const db = prepare(handle ?? (await connect()));
      save(db, "Mine");
      const held = db.bytes();
      const reloaded = await visit();
      expect(schema(reloaded), `${step}, the finished schema`).toEqual(finished);
      await expectSameRows(reloaded.bytes(), held, step);
    });
    expect(steps).toBeGreaterThan(20);
  });
});
