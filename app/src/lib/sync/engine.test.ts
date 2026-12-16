import { afterEach, describe, expect, it } from "vitest";
import { Clock, type RowId, writeCells } from "@monkey-tasks/schemas";
import { openSqlite } from "@monkey-tasks/schemas/sqlite";
import { createFakeAthena, type FakeAthena } from "@/testing/fake-athena";
import { describeSyncError, pullChanges, pushPending, SyncError } from "./engine";

const PULL_PAGE = 500;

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

  it("reads a stamp-ahead refusal as a clock problem", async () => {
    const { deps } = client();
    athena!.now = () => 1_000;
    await expect(pushPending(deps)).rejects.toThrow(
      "A change is stamped too far ahead. Check the phone's clock",
    );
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

async function seedLongFeed(): Promise<number> {
  const other = openSqlite(":memory:");
  const otherClock = new Clock(other, "other-aaaaaaaa");
  const count = Math.ceil((PULL_PAGE + 1) / 3);
  for (let i = 1; i <= count; i++) {
    writeCells(other, otherClock, "tasks", i.toString(16).padStart(20, "0") as RowId, {
      kind: "tasks",
      name: `Task ${i}`,
      created: "2026-12-15",
    });
  }
  await pushPending({
    db: other,
    clock: otherClock,
    config: { url: "http://athena.test", token: athena!.token },
    fetch: athena!.fetch,
    timeoutMs: 50,
  });
  other.close();
  athena!.requests.length = 0;
  return count * 3;
}

describe("a long pull", () => {
  it("asks again until a page is short", async () => {
    const { deps } = client();
    const total = await seedLongFeed();
    const count = total / 3;

    expect(await pullChanges(deps)).toBe(total);
    expect(athena!.requests).toEqual(["GET /pull", "GET /pull"]);
    expect(
      deps.db.get<{ n: number }>("SELECT COUNT(*) AS n FROM tasks"),
    ).toEqual({ n: count + 1 });
    const top = athena!.db.get<{ n: number }>(
      "SELECT COALESCE(MAX(seq),0) AS n FROM changes",
    );
    expect(deps.db.get("SELECT v FROM meta WHERE k='cursor'")).toEqual({
      v: String(top?.n),
    });
  });

  it("keeps the first page when a later page fails", async () => {
    const { deps } = client();
    const total = await seedLongFeed();
    const count = total / 3;
    let pulls = 0;
    const fetch: typeof deps.fetch = async (input, init) => {
      if (new URL(input).pathname === "/pull") {
        pulls++;
        if (pulls === 2) throw new TypeError("Network request failed");
      }
      return athena!.fetch(input, init);
    };
    await expect(pullChanges({ ...deps, fetch })).rejects.toThrow(
      "Cannot reach the server",
    );
    expect(deps.db.get("SELECT v FROM meta WHERE k='cursor'")).toEqual({
      v: String(PULL_PAGE),
    });
    expect(
      deps.db.get<{ n: number }>("SELECT COUNT(*) AS n FROM tasks"),
    ).toEqual({ n: count + 1 });
  });
});
