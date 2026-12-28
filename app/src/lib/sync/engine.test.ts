import { afterEach, describe, expect, it, vi } from "vitest";
import {
  applyPull,
  Clock,
  type PullResponse,
  type RowId,
  UnsentRejectionError,
  writeCells,
} from "@mzt-tang-athena/schemas";
import { openSqlite } from "@mzt-tang-athena/schemas/sqlite";
import { createFakeAthena, type FakeAthena } from "@/testing/fake-athena";
import {
  describeSyncError,
  HELD_BACK_BY_THE_SERVER,
  PULL_PAGE,
  pullChanges,
  pushPending,
  ServerUnreachable,
  SyncError,
} from "./engine";

const TASK = "a1".repeat(10) as RowId;

let athena: FakeAthena | null = null;
afterEach(() => {
  athena?.close();
  athena = null;
});

function client(url = "http://athena.test") {
  athena = createFakeAthena();
  const db = openSqlite(":memory:");
  const clock = new Clock(db, "phone-aaaaaaaa");
  writeCells(db, clock, "tasks", TASK, {
    kind: "tasks",
    name: "Call Mum",
    created: "2026-12-15",
  });
  return {
    db,
    deps: {
      db,
      clock,
      config: { url, token: athena.token },
      fetch: athena.fetch,
      timeoutMs: 50,
    },
  };
}

async function seedMoreThanOnePage(): Promise<number> {
  const desk = openSqlite(":memory:");
  const clock = new Clock(desk, "desk-bbbbbbbb");
  const tasks = Math.ceil((PULL_PAGE + 1) / 3);
  for (let i = 1; i <= tasks; i++) {
    writeCells(desk, clock, "tasks", i.toString(16).padStart(20, "0") as RowId, {
      kind: "tasks",
      name: `Task ${i}`,
      created: "2026-12-15",
    });
  }
  await pushPending({
    db: desk,
    clock,
    config: { url: "http://athena.test", token: athena!.token },
    fetch: athena!.fetch,
  });
  desk.close();
  athena!.requests.length = 0;
  return tasks;
}

describe("a pull longer than one page", () => {
  it("asks again until a page is short", async () => {
    const { db, deps } = client();
    const tasks = await seedMoreThanOnePage();
    expect(await pullChanges(deps)).toBe(tasks * 3);
    expect(athena!.requests).toEqual(["GET /pull", "GET /pull"]);
    expect(db.get("SELECT COUNT(*) AS n FROM tasks")).toEqual({ n: tasks + 1 });
  });

  it("asks for the next page only once the last one has landed", async () => {
    const { db, deps } = client();
    await seedMoreThanOnePage();
    let landed: () => void = () => undefined;
    const first = new Promise<void>((resolve) => (landed = resolve));
    const landPull = vi.fn(async (reply: PullResponse) => {
      await first;
      applyPull(db, deps.clock, reply);
    });
    const pulling = pullChanges({ ...deps, landPull });
    await vi.waitFor(() => expect(landPull).toHaveBeenCalledOnce());
    await new Promise((resolve) => setImmediate(resolve));
    expect(athena!.requests).toEqual(["GET /pull"]);
    landed();
    await pulling;
    expect(athena!.requests).toEqual(["GET /pull", "GET /pull"]);
  });

  it("goes on from the last whole page after one fails to land", async () => {
    const { db, deps } = client();
    const tasks = await seedMoreThanOnePage();
    let pages = 0;
    const landPull = async (reply: PullResponse) => {
      pages++;
      if (pages === 2) {
        throw new Error("The task database stopped answering");
      }
      applyPull(db, deps.clock, reply);
    };
    await expect(pullChanges({ ...deps, landPull })).rejects.toThrow("stopped answering");
    expect(db.get("SELECT v FROM meta WHERE k='cursor'")).toEqual({ v: String(PULL_PAGE) });
    expect(await pullChanges({ ...deps, landPull })).toBe(tasks * 3 - PULL_PAGE);
    expect(db.get("SELECT COUNT(*) AS n FROM tasks")).toEqual({ n: tasks + 1 });
  });
});

describe("a call", () => {
  it("gives up on a server that never answers", async () => {
    const { deps } = client();
    athena!.hang = true;
    await expect(pushPending(deps)).rejects.toThrow(
      "The server did not answer in time",
    );
    expect(deps.db.get("SELECT COUNT(*) AS n FROM log WHERE pushed=0")).toEqual({
      n: 3,
    });
  });

  it.each([200, 500])(
    "gives up on a %i reply whose body never arrives",
    async (status) => {
      const { deps } = client();
      const stalled: typeof deps.fetch = async (_url, init) => ({
        ok: status === 200,
        status,
        json: () =>
          new Promise<never>((_resolve, reject) => {
            init.signal.addEventListener("abort", () =>
              reject(new DOMException("aborted", "AbortError")),
            );
          }),
      });
      await expect(pullChanges({ ...deps, fetch: stalled })).rejects.toThrow(
        status === 200
          ? "The server did not answer in time"
          : "The server answered 500",
      );
    },
  );

  it.each([
    ["a server that never answers", true, { hang: true }],
    ["a network that is down", true, { offline: true }],
    ["a 500 reply", false, { status: 500 }],
    ["a refused stamp", false, { status: 422 }],
  ] as const)("says whether %s reached the server", async (_name, unreachable, fault) => {
    const { deps } = client();
    Object.assign(athena!, fault);
    const error = await pushPending(deps).then(() => null, (thrown: unknown) => thrown);
    expect(error).toBeInstanceOf(SyncError);
    expect(error instanceof ServerUnreachable).toBe(unreachable);
  });

  it("ends the call when the run's deadline passes", async () => {
    const { deps } = client();
    athena!.hang = true;
    const run = new AbortController();
    const pending = pushPending({ ...deps, timeoutMs: 60_000, signal: run.signal });
    run.abort();
    await expect(pending).rejects.toThrow("The server did not answer in time");
  });

  it("starts no call once the run's deadline has passed", async () => {
    const { deps } = client();
    athena!.hang = true;
    const run = new AbortController();
    run.abort();
    await expect(
      pushPending({ ...deps, timeoutMs: 60_000, signal: run.signal }),
    ).rejects.toThrow("The server did not answer in time");
  });

  it("drops a trailing slash from the address", async () => {
    const { deps } = client("http://athena.test///");
    await pushPending(deps);
    expect(athena!.requests).toEqual(["POST /push"]);
  });

  it("reads a 0.11 server's stamp-ahead refusal as a clock problem", async () => {
    const { deps } = client();
    athena!.legacy = true;
    athena!.now = () => 1_000;
    await expect(pushPending(deps)).rejects.toThrow(
      "A change is stamped too far ahead. The next sync gives it a fresh stamp",
    );
  });

  it("keeps the batch and says why when a reply rejects a change it never sent", async () => {
    const { deps } = client();
    const sent = deps.db.get("SELECT COUNT(*) AS n FROM log WHERE pushed=0");
    athena!.strangers = [
      {
        change: { stamp: "1800000000000-0000-desk-bbbbbbbb", table: "tasks", row: "c3".repeat(10), column: "title" },
        reason: "rule",
        message: "refused",
      },
    ];
    const error = await pushPending(deps).then(() => null, (thrown: unknown) => thrown);
    expect(error).toBeInstanceOf(UnsentRejectionError);
    expect(describeSyncError(error)).toBe(HELD_BACK_BY_THE_SERVER);
    expect(deps.db.get("SELECT COUNT(*) AS n FROM log WHERE pushed=0")).toEqual(sent);
  });

  it("rejects a reply that is not the wire shape", async () => {
    const { deps } = client();
    const reply = { ok: true, status: 200, json: async () => ({ nope: 1 }) };
    await expect(
      pullChanges({ ...deps, fetch: async () => reply }),
    ).rejects.toSatisfy(
      (error) => describeSyncError(error) === "The server's reply was not understood",
    );
  });

  it("leaves the cursor alone when the reply fails", async () => {
    const { deps } = client();
    athena!.offline = true;
    await expect(pullChanges(deps)).rejects.toBeInstanceOf(SyncError);
    expect(deps.db.get("SELECT v FROM meta WHERE k='cursor'")).toBeUndefined();
  });
});
