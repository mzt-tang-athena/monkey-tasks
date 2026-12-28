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
] as const;

const wasm = await startSqlite({ locateFile: () => wasmUrl() });
const api = Factory(wasm);
let visits = 0;
let storage = new FakeBrowserStorage();

function newBrowser() {
  storage = new FakeBrowserStorage();
  storage.install();
}

async function connect() {
  const folder = `visit-${++visits}`;
  storage.held.clear();
  api.vfs_register(await BrowserFiles.open(folder, wasm), false);
  return wasmHandle(wasm, await api.open_v2("./tasks.db", undefined, folder));
}

function prepare(handle: Awaited<ReturnType<typeof connect>>): Db {
  handle.execSync(WEB_PRAGMAS);
  const db = dbFromExpo(handle);
  migrate(db);
  return db;
}

const visit = async () => prepare(await connect());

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

function contents(db: Db) {
  const tables = db.all<{ name: string }>(
    "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'",
  );
  return Object.fromEntries(
    tables.map(({ name }) => [name, db.all(`SELECT * FROM "${name}" ORDER BY 1,2`)]),
  );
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
  scenario: (step: string, startFailing: () => void, stopFailing: () => void) => unknown,
): Promise<number> {
  let step = 0;
  let reached = true;
  while (reached) {
    step++;
    newBrowser();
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

describe.each(FAILURES)("a browser that refuses a file change %s", (_, fails) => {
  it("still holds after a reload what the page held", async () => {
    const steps = await failEachChangeInTurn(fails, async (step, start, stop) => {
      const db = await visit();
      pull(db, 0, 40);
      save(db, "Mine, unsent");
      const before = contents(db);
      start();
      const landed = await worked(() => pull(db, 40, 40));
      const saved = await worked(() => save(db, "Saved while full"));
      stop();
      if (!landed && !saved) {
        expect(contents(db), step).toEqual(before);
      }
      pull(db, 40, 40);
      save(db, "Saved with room");
      const held = contents(db);
      const reloaded = await visit();
      expect(contents(reloaded), step).toEqual(held);
      expect(reloaded.get("PRAGMA integrity_check"), step).toEqual({
        integrity_check: "ok",
      });
    });
    expect(steps).toBeGreaterThan(20);
  });

  it("opens in the same page and after a reload, once it takes changes", async () => {
    const steps = await failEachChangeInTurn(fails, async (step, start, stop) => {
      start();
      let handle: Awaited<ReturnType<typeof connect>> | undefined;
      await worked(async () => prepare((handle = await connect())));
      stop();
      const db = prepare(handle ?? (await connect()));
      save(db, "Mine");
      const held = contents(db);
      expect(contents(await visit()), step).toEqual(held);
    });
    expect(steps).toBeGreaterThan(20);
  });
});
