import { beforeEach, describe, expect, it, vi } from "vitest";

const world = vi.hoisted(() => ({
  gate: null as Promise<void> | null,
  cancelledAll: 0,
  dismissedAll: 0,
  failCancel: false,
}));

vi.mock("react-native", () => ({ Platform: { OS: "android" } }));
vi.mock("expo-file-system", async () => {
  const { sharedFakeAppFiles } = await import("@/testing/fake-app-files");
  return {
    File: sharedFakeAppFiles.File,
    Paths: { document: sharedFakeAppFiles.document },
  };
});
vi.mock("@/lib/notifications", () => ({
  cancelAllScheduled: async () => {
    await world.gate;
    if (world.failCancel) {
      throw new Error("os refused");
    }
    world.cancelledAll += 1;
  },
  dismissAllDelivered: async () => {
    world.dismissedAll += 1;
  },
}));
vi.mock("@/lib/task-db/open", () => ({
  openTaskDb: () => db,
}));

import { openSqlite } from "@monkey-tasks/schemas/sqlite";
import type { Db } from "@monkey-tasks/schemas";
import { loadAcked, recordAcks } from "./acked";
import { loadActionFailures, recordActionFailure } from "./action-failures";
import { writeJson } from "./json-store";
import {
  OLD_ALARM_STATE_KEY,
  oldAlarmStateRetired,
  retireOldAlarmState,
} from "./old-alarm-state";
import { sharedFakeAppFiles } from "@/testing/fake-app-files";

const OLD_FILES = [
  "monkey-tasks-handled-actions.json",
  "monkey-tasks-acked-alerts.json",
  "monkey-tasks-action-failures.json",
];

let db: Db;

beforeEach(() => {
  sharedFakeAppFiles.reset();
  world.gate = null;
  world.cancelledAll = 0;
  world.dismissedAll = 0;
  world.failCancel = false;
  db = openSqlite(":memory:");
  db.run(
    "CREATE TABLE IF NOT EXISTS meta(k TEXT PRIMARY KEY, v TEXT) WITHOUT ROWID",
  );
});

function seedOldRecords(): void {
  recordAcks([{ taskId: "content://vault/Tasks/Call.md", base: 1 }], 10);
  recordActionFailure({
    id: "content://vault/Tasks/Call.md|done",
    taskId: "content://vault/Tasks/Call.md",
    name: "Call Mum",
    action: { kind: "done" },
    message: "disk full",
    at: 10,
  });
  writeJson("monkey-tasks-handled-actions.json", "monkey-tasks.handled-actions", {
    "content://vault/Tasks/Call.md|done": 10,
  });
  for (const name of OLD_FILES) {
    sharedFakeAppFiles.files.set(`file:///documents/${name}.tmp`, '{"stale":1}');
  }
}

describe("the first launch on the database", () => {
  it("cancels every ring and clears the old press, ack and failure records", async () => {
    seedOldRecords();

    await expect(retireOldAlarmState()).resolves.toBe(true);

    expect(world.cancelledAll).toBe(1);
    expect(world.dismissedAll).toBe(1);
    for (const name of OLD_FILES) {
      expect(sharedFakeAppFiles.files.has(`file:///documents/${name}`)).toBe(
        false,
      );
      expect(sharedFakeAppFiles.files.has(`file:///documents/${name}.tmp`)).toBe(
        false,
      );
    }
    expect(loadAcked()).toEqual({});
    expect(loadActionFailures()).toEqual([]);
    expect(oldAlarmStateRetired(db)).toBe(true);
  });

  it("runs once and leaves later launches alone", async () => {
    seedOldRecords();
    await retireOldAlarmState();

    const now = Date.now();
    recordAcks([{ taskId: "row-1", base: 2 }], now);
    await expect(retireOldAlarmState()).resolves.toBe(false);

    expect(world.cancelledAll).toBe(1);
    expect(loadAcked()).toEqual({ "row-1|2": now });
  });

  it("runs again after a kill before it marks the flag", async () => {
    seedOldRecords();
    world.failCancel = true;
    await expect(retireOldAlarmState()).rejects.toThrow("os refused");
    expect(oldAlarmStateRetired(db)).toBe(false);

    world.failCancel = false;
    await expect(retireOldAlarmState()).resolves.toBe(true);
    expect(oldAlarmStateRetired(db)).toBe(true);
    expect(db.get("SELECT v FROM meta WHERE k=?", OLD_ALARM_STATE_KEY)).toEqual({
      v: "1",
    });
  });

  it("runs the work once for callers that overlap", async () => {
    seedOldRecords();
    let release = () => {};
    world.gate = new Promise<void>((resolve) => {
      release = resolve;
    });

    const calls = [
      retireOldAlarmState(),
      retireOldAlarmState(),
      retireOldAlarmState(),
    ];
    await new Promise((resolve) => setTimeout(resolve, 0));
    release();

    await expect(Promise.all(calls)).resolves.toEqual([true, true, true]);
    expect(world.cancelledAll).toBe(1);
    expect(world.dismissedAll).toBe(1);
  });

  it("lets the next call retry after overlapping callers fail", async () => {
    seedOldRecords();
    let release = () => {};
    world.gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    world.failCancel = true;

    const calls = [retireOldAlarmState(), retireOldAlarmState()];
    const settled = Promise.allSettled(calls);
    await new Promise((resolve) => setTimeout(resolve, 0));
    release();
    const results = await settled;

    expect(results.map((result) => result.status)).toEqual([
      "rejected",
      "rejected",
    ]);
    expect(world.cancelledAll).toBe(0);

    world.gate = null;
    world.failCancel = false;
    await expect(retireOldAlarmState()).resolves.toBe(true);
    expect(world.cancelledAll).toBe(1);
    expect(oldAlarmStateRetired(db)).toBe(true);
  });

  it("returns on the flag after a success, with no more work", async () => {
    await retireOldAlarmState();
    await expect(
      Promise.all([retireOldAlarmState(), retireOldAlarmState()]),
    ).resolves.toEqual([false, false]);
    expect(world.cancelledAll).toBe(1);
  });
});
