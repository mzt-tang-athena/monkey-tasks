import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { RowId, TaskRowPatch } from "@mzt-tang-athena/schemas";
import { createFakeAthena, type FakeAthena } from "@/testing/fake-athena";
import {
  createFakePhone,
  createFakeTime,
  settle,
  type FakePhone,
  type FakeTime,
} from "@/testing/fake-phone";
import { HELD_BACK_BY_THE_SERVER, PUSH_BATCH, STORAGE_FULL } from "./engine";
import { DEBOUNCE_MS, HEADLESS_TIMEOUT_MS } from "./service";
import { backoffMs } from "./state";

const TASK = "a1".repeat(10) as RowId;
const OTHER = "b2".repeat(10) as RowId;
const DAY = 24 * 60 * 60_000;

const stranger = {
  stamp: "1800000000000-0000-desk-bbbbbbbb",
  table: "tasks",
  row: "c3".repeat(10),
  column: "status",
  value: null,
  node: "desk-bbbbbbbb",
};

function serverTitle(id: RowId): string | undefined {
  const row = athena.db.get<{ title: string | null }>("SELECT title FROM tasks WHERE id=?", id);
  return row === undefined ? undefined : (row.title ?? undefined);
}

function newerColumn(id: RowId) {
  return {
    stamp: `${String(time.now() + 1).padStart(13, "0")}-0000-desk-bbbbbbbb`,
    table: "tasks",
    row: id,
    column: "colour",
    value: "red",
    node: "desk-bbbbbbbb",
  };
}

const base: TaskRowPatch = {
  kind: "tasks",
  name: "Call Mum",
  created: "2026-12-15",
};

let time: FakeTime;
let athena: FakeAthena;
let phones: FakePhone[];

function phone(node: string, offsetMs = 0): FakePhone {
  const made = createFakePhone(node, athena, time, offsetMs);
  phones.push(made);
  return made;
}

beforeEach(() => {
  time = createFakeTime();
  athena = createFakeAthena({ now: () => time.now() });
  phones = [];
});

afterEach(() => {
  for (const made of phones) {
    made.close();
  }
  athena.close();
});

describe("two phones", () => {
  it("converge after edits made offline", async () => {
    const a = phone("phone-aaaaaaaa");
    const b = phone("phone-bbbbbbbb");
    a.write(TASK, { ...base, title: "from a" });
    await a.service.sync();
    await b.service.sync();
    expect(b.title(TASK)).toBe("from a");

    athena.offline = true;
    time.advance(1000);
    a.write(TASK, { title: "a edits offline" });
    a.write(OTHER, { ...base, name: "Only on a" });
    time.advance(1000);
    b.write(TASK, { title: "b edits offline, later" });
    b.write(TASK, { body: "b's body" });
    expect(await a.service.sync()).toMatchObject({ kind: "failed" });
    expect(await b.service.sync()).toMatchObject({ kind: "failed" });
    expect(a.service.status().unsent).toBe(4);
    expect(b.service.status().unsent).toBe(2);

    athena.offline = false;
    await a.service.sync();
    await b.service.sync();
    await a.service.sync();

    for (const side of [a, b]) {
      expect(side.title(TASK)).toBe("b edits offline, later");
      expect(side.service.status().unsent).toBe(0);
      expect(side.service.status().error).toBeNull();
    }
    expect(a.db.get("SELECT body FROM tasks WHERE id=?", TASK)).toEqual({
      body: "b's body",
    });
    expect(b.db.get("SELECT name FROM tasks WHERE id=?", OTHER)).toEqual({
      name: "Only on a",
    });
  });

  it("keep a later edit from a phone whose clock runs ten minutes slow", async () => {
    const fast = phone("phone-aaaaaaaa");
    const slow = phone("phone-bbbbbbbb", -10 * 60_000);
    fast.write(TASK, { ...base, title: "first" });
    await fast.service.sync();
    await slow.service.sync();
    expect(slow.clock.offset).toBe(10 * 60_000);
    time.advance(60_000);
    slow.write(TASK, { title: "later, from the slow phone" });
    await slow.service.sync();
    await fast.service.sync();
    expect(fast.title(TASK)).toBe("later, from the slow phone");
  });
});

describe("offline", () => {
  it("lets writes land and counts them as not sent", async () => {
    const a = phone("phone-aaaaaaaa");
    athena.offline = true;
    a.write(TASK, base);
    expect(a.service.status().unsent).toBe(3);
    expect(await a.service.sync()).toEqual({
      kind: "failed",
      error: "Cannot reach the server",
    });
    a.write(TASK, { title: "still writing" });
    expect(a.title(TASK)).toBe("still writing");
    const status = a.service.status();
    expect(status.unsent).toBe(4);
    expect(status.error).toBe("Cannot reach the server");
    expect(status.lastSync).toBeNull();
  });

  it("sends everything once the network is back", async () => {
    const a = phone("phone-aaaaaaaa");
    athena.offline = true;
    a.write(TASK, base);
    await a.service.sync();
    athena.offline = false;
    expect(await a.service.sync()).toEqual({ kind: "ok", sent: 3, received: 0 });
    const status = a.service.status();
    expect(status.unsent).toBe(0);
    expect(status.error).toBeNull();
    expect(status.lastSync).toBe(time.now());
  });

  it("never lets a hung network hold a write", async () => {
    const a = phone("phone-aaaaaaaa");
    athena.hang = true;
    a.write(TASK, base);
    a.service.noteWrite();
    time.advance(DEBOUNCE_MS);
    await settle();
    expect(athena.requests).toEqual(["POST /push"]);
    a.write(TASK, { title: "written while the push hangs" });
    expect(a.title(TASK)).toBe("written while the push hangs");
  });
});

describe("push after a write", () => {
  it("waits for two quiet seconds", async () => {
    const a = phone("phone-aaaaaaaa");
    a.write(TASK, base);
    a.service.noteWrite();
    time.advance(1500);
    a.write(TASK, { title: "again" });
    a.service.noteWrite();
    time.advance(1500);
    await settle();
    expect(athena.requests).toEqual([]);
    time.advance(500);
    await settle();
    expect(athena.requests).toEqual(["POST /push"]);
    expect(a.service.status().unsent).toBe(0);
  });

  it("pushes only, with no pull", async () => {
    const a = phone("phone-aaaaaaaa");
    a.write(TASK, base);
    a.service.noteWrite();
    time.advance(DEBOUNCE_MS);
    await settle();
    expect(athena.requests).toEqual(["POST /push"]);
  });

  it("does nothing when nothing is unsent", async () => {
    const a = phone("phone-aaaaaaaa");
    a.service.noteWrite();
    expect(time.pending()).toEqual([]);
  });

  it("sends a write that lands while a push is in flight", async () => {
    const a = phone("phone-aaaaaaaa");
    a.write(TASK, base);
    let open = () => {};
    athena.gate = new Promise<void>((resolve) => {
      open = resolve;
    });
    const first = a.service.pushOnce();
    await settle();
    a.write(TASK, { title: "during" });
    a.service.noteWrite();
    expect(time.pending()).toEqual([HEADLESS_TIMEOUT_MS]);
    athena.gate = null;
    open();
    await first;
    expect(time.pending()).toEqual([DEBOUNCE_MS]);
    time.advance(DEBOUNCE_MS);
    await settle();
    expect(a.service.status().unsent).toBe(0);
    expect(athena.requests).toEqual(["POST /push", "POST /push"]);
  });

  it("sends nothing without a saved server", async () => {
    const a = phone("phone-aaaaaaaa");
    a.config.value = null;
    a.write(TASK, base);
    a.service.noteWrite();
    expect(time.pending()).toEqual([]);
    expect(await a.service.sync()).toEqual({ kind: "off" });
    expect(athena.requests).toEqual([]);
    expect(a.service.status()).toMatchObject({ configured: false, unsent: 3 });
  });
});

describe("backoff", () => {
  it("doubles from five seconds to a cap of two minutes", () => {
    expect([1, 2, 3, 4, 5, 6, 7, 20].map(backoffMs)).toEqual([
      5000, 10_000, 20_000, 40_000, 80_000, 120_000, 120_000, 120_000,
    ]);
  });

  it("retries a failed push after its delay, then again after double", async () => {
    const a = phone("phone-aaaaaaaa");
    athena.status = 500;
    a.write(TASK, base);
    a.service.noteWrite();
    time.advance(DEBOUNCE_MS);
    await settle();
    expect(athena.requests).toHaveLength(1);
    expect(a.service.status().error).toBe("The server answered 500");
    expect(time.pending()).toEqual([5000]);
    time.advance(5000);
    await settle();
    expect(athena.requests).toHaveLength(2);
    expect(time.pending()).toEqual([10_000]);
    athena.status = null;
    time.advance(10_000);
    await settle();
    expect(athena.requests).toHaveLength(3);
    expect(a.service.status()).toMatchObject({ unsent: 0, error: null });
    expect(time.pending()).toEqual([]);
  });

  it("makes a new write wait for the retry time", async () => {
    const a = phone("phone-aaaaaaaa");
    athena.offline = true;
    a.write(TASK, base);
    await a.service.sync();
    const retry = a.service.status().retryAt;
    expect(retry).toBe(time.now() + 5000);
    time.advance(3000);
    a.write(TASK, { title: "more" });
    a.service.noteWrite();
    expect(time.pending()).toEqual([2000]);
  });

  it("lets a person's Sync now try inside the backoff", async () => {
    const a = phone("phone-aaaaaaaa");
    athena.offline = true;
    a.write(TASK, base);
    await a.service.sync();
    athena.offline = false;
    expect(await a.service.sync()).toMatchObject({ kind: "ok", sent: 3 });
  });

  it("counts each failure and doubles the wait", async () => {
    const a = phone("phone-aaaaaaaa");
    athena.offline = true;
    a.write(TASK, base);
    await a.service.sync();
    await a.service.sync();
    expect(a.service.status().retryAt).toBe(time.now() + 10_000);
  });
});

describe("a phone whose storage is full", () => {
  function fillUp(a: FakePhone): () => void {
    for (const when of ["INSERT", "UPDATE"]) {
      a.db.run(
        `CREATE TRIGGER full_${when} BEFORE ${when} ON meta BEGIN SELECT RAISE(ABORT,'database or disk is full'); END`,
      );
    }
    return () => {
      a.db.run("DROP TRIGGER full_INSERT");
      a.db.run("DROP TRIGGER full_UPDATE");
    };
  }

  it("says so though nothing can be saved, and keeps the last good sync", async () => {
    const a = phone("phone-aaaaaaaa");
    await a.service.sync();
    const { lastSync } = a.service.status();
    a.write(TASK, base);
    const makeRoom = fillUp(a);
    expect(await a.service.sync()).toEqual({ kind: "failed", error: STORAGE_FULL });
    expect(a.service.status()).toMatchObject({ error: STORAGE_FULL, lastSync, unsent: 3 });
    makeRoom();
    expect(a.service.status().error).toBe(STORAGE_FULL);
    expect(await a.service.sync()).toMatchObject({ kind: "ok", sent: 3 });
    expect(a.service.status()).toMatchObject({ error: null, retryAt: null, unsent: 0 });
    expect(serverTitle(TASK)).toBeUndefined();
    expect(athena.db.get("SELECT COUNT(*) AS n FROM changes")).toEqual({ n: 3 });
  });

  it("waits longer after each try instead of asking again at once", async () => {
    const a = phone("phone-aaaaaaaa");
    a.write(TASK, base);
    const makeRoom = fillUp(a);
    await a.service.sync();
    expect(time.pending()).toEqual([5000]);
    time.advance(5000);
    await settle();
    expect(time.pending()).toEqual([10_000]);
    makeRoom();
    time.advance(10_000);
    await settle();
    expect(a.service.status()).toMatchObject({ error: null, unsent: 0 });
    expect(time.pending()).toEqual([]);
  });
});

describe("a headless press", () => {
  it("pushes once and starts no pull", async () => {
    const a = phone("phone-aaaaaaaa");
    a.write(TASK, base);
    expect(await a.service.pushOnce()).toEqual({ kind: "ok", sent: 3, received: 0 });
    expect(athena.requests).toEqual(["POST /push"]);
    expect(athena.db.all("SELECT * FROM changes")).toHaveLength(3);
  });

  it("never throws when the network is down", async () => {
    const a = phone("phone-aaaaaaaa");
    athena.offline = true;
    a.write(TASK, base);
    await expect(a.service.pushOnce()).resolves.toEqual({
      kind: "failed",
      error: "Cannot reach the server",
    });
    expect(a.service.status().unsent).toBe(3);
  });
});

describe("runs take turns", () => {
  it("shares one run between two requests", async () => {
    const a = phone("phone-aaaaaaaa");
    a.write(TASK, base);
    const [first, second] = await Promise.all([
      a.service.sync(),
      a.service.sync(),
    ]);
    expect(first).toBe(second);
    expect(athena.requests).toEqual(["POST /push", "GET /pull"]);
  });

  it("runs a pull after a push-only run that was ahead of it", async () => {
    const a = phone("phone-aaaaaaaa");
    a.write(TASK, base);
    const push = a.service.pushOnce();
    const full = a.service.sync();
    await Promise.all([push, full]);
    expect(athena.requests).toEqual(["POST /push", "GET /pull"]);
  });
});

describe("the server's answers", () => {
  it("names a refused token", async () => {
    const a = phone("phone-aaaaaaaa");
    a.config.value = { url: "http://athena.test", token: "wrong".repeat(10) };
    a.write(TASK, base);
    expect(await a.service.sync()).toEqual({
      kind: "failed",
      error: "The server refused the token",
    });
    expect(a.service.status().unsent).toBe(3);
  });

  it("still pulls other phones' edits after a refused push", async () => {
    athena.legacy = true;
    const desk = phone("desk-bbbbbbbb");
    desk.write(TASK, { ...base, title: "from the desk" });
    expect(await desk.service.sync()).toMatchObject({ kind: "ok" });

    const ahead = phone("phone-aaaaaaaa", 2 * DAY);
    ahead.write(OTHER, { ...base, title: "stamped two days ahead" });
    const refused = "A change is stamped too far ahead. The next sync gives it a fresh stamp";
    expect(await ahead.service.sync()).toEqual({ kind: "failed", error: refused });
    expect(ahead.title(TASK)).toBe("from the desk");
    expect(ahead.service.status()).toMatchObject({ unsent: 4, error: refused });
  });

  it("restamps an ahead edit at the pull, so a server on 0.11 takes it next", async () => {
    athena.legacy = true;
    const ahead = phone("phone-aaaaaaaa", 2 * DAY);
    ahead.write(OTHER, { ...base, title: "stamped two days ahead" });
    expect(await ahead.service.sync()).toMatchObject({ kind: "failed" });

    expect(await ahead.service.sync()).toMatchObject({ kind: "ok", sent: 4 });
    expect(ahead.service.status()).toMatchObject({ unsent: 0, error: null });
    const desk = phone("desk-bbbbbbbb");
    await desk.service.sync();
    expect(desk.title(OTHER)).toBe("stamped two days ahead");
  });

  it("lands the good changes of a push and restamps the ahead one", async () => {
    const a = phone("phone-aaaaaaaa");
    a.write(TASK, { ...base, title: "good edit" });
    a.clock.observeServerTime(time.now() + 2 * DAY);
    a.write(OTHER, { ...base, title: "stamped two days ahead" });

    expect(await a.service.sync()).toMatchObject({ kind: "ok" });
    expect(serverTitle(TASK)).toBe("good edit");
    expect(serverTitle(OTHER)).toBeUndefined();
    expect(a.service.status()).toMatchObject({ unsent: 4, parked: [] });

    expect(await a.service.sync()).toMatchObject({ kind: "ok", sent: 4 });
    expect(serverTitle(OTHER)).toBe("stamped two days ahead");
    expect(a.service.status().unsent).toBe(0);
  });

  it("holds back the push when the server names a change it never sent", async () => {
    const desk = phone("desk-bbbbbbbb");
    desk.write(TASK, { ...base, title: "from the desk" });
    await desk.service.sync();
    const a = phone("phone-aaaaaaaa");
    a.write(OTHER, { ...base, title: "waits on the phone" });
    athena.strangers = [{ change: stranger, reason: "rule", message: "a deed needs a status" }];

    expect(await a.service.sync()).toEqual({
      kind: "failed",
      error: HELD_BACK_BY_THE_SERVER,
    });
    expect(a.service.status()).toMatchObject({ unsent: 4, error: HELD_BACK_BY_THE_SERVER });
    expect(a.title(TASK)).toBe("from the desk");
    expect(athena.requests.slice(-2)).toEqual(["POST /push", "GET /pull"]);

    athena.strangers = [];
    expect(await a.service.sync()).toMatchObject({ kind: "ok", sent: 4 });
    expect(a.service.status()).toMatchObject({ unsent: 0, error: null });
    expect(serverTitle(OTHER)).toBe("waits on the phone");
  });

  it("parks a pulled change it cannot read and lands the rest", async () => {
    const desk = phone("desk-bbbbbbbb");
    desk.write(TASK, { ...base, title: "from the desk" });
    await desk.service.sync();
    athena.unreadable = [newerColumn(TASK)];

    const a = phone("phone-aaaaaaaa");
    expect(await a.service.sync()).toMatchObject({ kind: "ok" });
    expect(a.title(TASK)).toBe("from the desk");
    const [parked] = a.service.status().parked;
    expect(parked).toMatchObject({
      source: "pull",
      reason: "schema",
      field: "colour",
      item: "from the desk",
    });

    expect(await a.service.settle(parked!.id, "retry")).toMatchObject({ kind: "ok" });
    expect(a.service.status().parked).toHaveLength(1);
    expect(await a.service.settle(parked!.id, "drop")).toMatchObject({ kind: "ok" });
    expect(a.service.status().parked).toEqual([]);
    a.db.run("DELETE FROM meta WHERE k='cursor'");
    await a.service.sync();
    expect(a.service.status().parked).toEqual([]);
  });

  it("parks a pushed change the server refuses, and a drop takes the server's value", async () => {
    const desk = phone("desk-bbbbbbbb");
    desk.write(TASK, { ...base, kind: "deeds", status: "active", title: "a deed" });
    await desk.service.sync();
    time.advance(1000);
    const a = phone("phone-aaaaaaaa");
    a.write(TASK, { ...base, title: "a task with the same id" });

    expect(await a.service.sync()).toMatchObject({ kind: "ok" });
    expect(a.service.status().unsent).toBe(0);
    const pushed = a.service.status().parked.find((entry) => entry.source === "push");
    expect(pushed).toMatchObject({ reason: "rule", field: "kind" });
    expect(serverTitle(TASK)).toBe("a task with the same id");

    const pulled = a.service.status().parked.find((entry) => entry.source === "pull");
    expect(pulled).toMatchObject({ reason: "rule", field: "status" });

    athena.offline = true;
    expect(await a.service.settle(pushed!.id, "drop")).toMatchObject({ kind: "failed" });
    expect(a.service.status().parked).toEqual([]);
    expect(a.db.get("SELECT kind, status FROM tasks WHERE id=?", TASK)).toEqual({
      kind: "deeds",
      status: "active",
    });
  });

  it("gives a cell back this phone's own earlier value when a refused edit is dropped", async () => {
    const desk = phone("desk-bbbbbbbb");
    desk.write(TASK, { name: "Water plants", created: "2026-12-15" });
    await desk.service.sync();
    const a = phone("phone-aaaaaaaa");
    await a.service.sync();
    a.write(TASK, { due: "2027-01-01" });
    await a.service.sync();
    desk.write(TASK, { kind: "quests" });
    await desk.service.sync();
    time.advance(1000);
    a.write(TASK, { due: null });
    await a.service.sync();
    const [refused] = a.service.status().parked;
    expect(refused).toMatchObject({ source: "push", field: "due", message: "a quest needs due" });

    await a.service.settle(refused!.id, "drop");

    const due = "SELECT due FROM tasks WHERE id=?";
    expect(athena.db.get(due, TASK)).toEqual({ due: "2027-01-01" });
    expect(a.db.get(due, TASK)).toEqual({ due: "2027-01-01" });
  });

  it("loses no edit when a server on 0.11 refuses a batch for a broken rule", async () => {
    athena.legacy = true;
    const desk = phone("desk-bbbbbbbb");
    desk.write(TASK, { ...base, kind: "deeds", status: "active", title: "a deed" });
    await desk.service.sync();
    time.advance(1000);
    const a = phone("phone-aaaaaaaa");
    a.write(TASK, { ...base, title: "a task with the same id" });

    expect(await a.service.sync()).toEqual({ kind: "failed", error: "The server answered 500" });
    expect(a.service.status().unsent).toBe(4);
    expect(serverTitle(TASK)).toBe("a deed");
  });

  it("still pulls after a push the server failed", async () => {
    const a = phone("phone-aaaaaaaa");
    a.write(TASK, base);
    athena.status = 500;
    expect(await a.service.sync()).toEqual({
      kind: "failed",
      error: "The server answered 500",
    });
    expect(athena.requests).toEqual(["POST /push", "GET /pull"]);
  });

  it("skips the pull when the push cannot reach the server", async () => {
    const a = phone("phone-aaaaaaaa");
    a.write(TASK, base);
    athena.offline = true;
    expect(await a.service.sync()).toEqual({
      kind: "failed",
      error: "Cannot reach the server",
    });
    expect(athena.requests).toEqual(["POST /push"]);
  });

  it("learns the server's clock from each reply", async () => {
    const a = phone("phone-aaaaaaaa", -5 * 60_000);
    await a.service.sync();
    expect(a.clock.offset).toBe(5 * 60_000);
  });

  it("sends a long log in batches and marks each as it lands", async () => {
    const a = phone("phone-aaaaaaaa");
    for (let at = 0; at < PUSH_BATCH + 20; at++) {
      a.write(TASK, { title: `edit ${at}` });
    }
    time.advance(0);
    expect(await a.service.pushOnce()).toMatchObject({
      kind: "ok",
      sent: PUSH_BATCH + 20,
    });
    expect(athena.requests).toEqual(["POST /push", "POST /push"]);
    expect(a.service.status().unsent).toBe(0);
  });

  it("changes nothing when the same push arrives twice", async () => {
    const a = phone("phone-aaaaaaaa");
    a.write(TASK, base);
    await a.service.pushOnce();
    a.db.run("UPDATE log SET pushed=0");
    await a.service.pushOnce();
    expect(athena.db.all("SELECT * FROM changes")).toHaveLength(3);
  });
});

describe("settling a held back change", () => {
  async function heldBack(): Promise<{ a: FakePhone; id: number }> {
    const desk = phone("desk-bbbbbbbb");
    desk.write(TASK, { ...base, title: "from the desk" });
    await desk.service.sync();
    athena.unreadable = [newerColumn(TASK)];
    const a = phone("phone-aaaaaaaa");
    await a.service.sync();
    const [parked] = a.service.status().parked;
    return { a, id: parked!.id };
  }

  function holdRequests(): () => void {
    let release: () => void = () => undefined;
    athena.gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    return () => {
      athena.gate = null;
      release();
    };
  }

  it("runs a Drop pressed during a sync once that sync ends", async () => {
    const { a, id } = await heldBack();
    const release = holdRequests();
    const running = a.service.sync();
    await settle();
    const dropping = a.service.settle(id, "drop");
    release();
    await Promise.all([running, dropping]);
    expect(a.service.status().parked).toEqual([]);
  });

  it("changes nothing until the sync in flight ends", async () => {
    const { a, id } = await heldBack();
    const release = holdRequests();
    const running = a.service.sync();
    await settle();
    const sent = athena.requests.length;
    const dropping = a.service.settle(id, "drop");
    await settle();
    expect(a.service.status().parked).toHaveLength(1);
    expect(athena.requests).toHaveLength(sent);
    release();
    await Promise.all([running, dropping]);
    expect(athena.requests.slice(sent)).toEqual(["GET /pull"]);
  });

  it("records a Drop the database refuses, so Settings shows it", async () => {
    const { a, id } = await heldBack();
    a.db.run("DROP TABLE dropped");
    const outcome = await a.service.settle(id, "drop");
    expect(outcome).toMatchObject({ kind: "failed" });
    expect(a.service.status().error).toBe(
      outcome.kind === "failed" ? outcome.error : "not failed",
    );
    expect(a.service.status().error).toMatch(/dropped/);
  });
});

describe("status", () => {
  it("tells a listener after each write and each run", async () => {
    const a = phone("phone-aaaaaaaa");
    let heard = 0;
    a.service.subscribe(() => {
      heard++;
    });
    a.write(TASK, base);
    a.service.noteWrite();
    expect(heard).toBe(1);
    await a.service.sync();
    expect(heard).toBe(2);
  });
});

describe("a headless push", () => {
  it("has one deadline across every batch of a big backlog", async () => {
    const a = phone("phone-aaaaaaaa");
    for (let at = 0; at < 180; at++) {
      a.write(`${at.toString(16).padStart(2, "0")}${"c3".repeat(9)}` as RowId, base);
    }
    expect(a.service.status().unsent).toBeGreaterThan(PUSH_BATCH);
    let open = () => {};
    athena.gate = new Promise<void>((resolve) => {
      open = resolve;
    });
    const run = a.service.pushOnce();
    await settle();
    expect(athena.requests).toEqual(["POST /push"]);
    time.advance(HEADLESS_TIMEOUT_MS - 1000);
    athena.gate = null;
    athena.hang = true;
    open();
    await settle();
    expect(athena.requests).toEqual(["POST /push", "POST /push"]);
    time.advance(1000);
    expect(await run).toEqual({
      kind: "failed",
      error: "The server did not answer in time",
    });
    expect(a.service.status().unsent).toBeGreaterThan(0);
    expect(a.service.status().unsent).toBeLessThan(180 * 3);
  });

  it("leaves no deadline timer behind when the push ends", async () => {
    const a = phone("phone-aaaaaaaa");
    a.write(TASK, base);
    expect(await a.service.pushOnce()).toMatchObject({ kind: "ok", sent: 3 });
    expect(time.pending()).toEqual([]);
  });
});

describe("a listener that throws", () => {
  it("fails neither the run nor the runs after it", async () => {
    const a = phone("phone-aaaaaaaa");
    a.service.subscribe(() => {
      throw new Error("screen is gone");
    });
    a.write(TASK, base);
    expect(await a.service.sync()).toMatchObject({ kind: "ok", sent: 3 });
    a.write(TASK, { title: "after" });
    expect(await a.service.sync()).toMatchObject({ kind: "ok", sent: 1 });
    a.write(TASK, { title: "again" });
    a.service.noteWrite();
    expect(time.pending()).toEqual([DEBOUNCE_MS]);
  });

  it("does not hold a flight open for a later write", async () => {
    const a = phone("phone-aaaaaaaa");
    a.service.subscribe(() => {
      throw new Error("screen is gone");
    });
    a.write(TASK, base);
    await a.service.pushOnce();
    a.write(TASK, { title: "later" });
    a.service.noteWrite();
    expect(time.pending()).toEqual([DEBOUNCE_MS]);
    time.advance(DEBOUNCE_MS);
    await settle();
    expect(a.service.status().unsent).toBe(0);
  });
});
