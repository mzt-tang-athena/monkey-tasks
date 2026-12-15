import {
  centralChangesSince,
  migrateCentral,
  pullRequest,
  pushRequest,
  recordPush,
  StampAheadError,
  type Db,
} from "@monkey-tasks/schemas";
import { openSqlite, type SqliteDb } from "@monkey-tasks/schemas/sqlite";
import type { FetchLike } from "@/lib/sync/engine";

export type FakeAthena = {
  /** The central database, to read what the server holds. */
  db: Db;
  fetch: FetchLike;
  token: string;
  /** Every request, as `METHOD /path`, in order. */
  requests: string[];
  /** While true, a request fails the way a phone with no network does. */
  offline: boolean;
  /** While set, a request answers with this status and no work done. */
  status: number | null;
  /** While true, a request never answers until its signal aborts. */
  hang: boolean;
  /** While set, a request waits for it before the server does any work. */
  gate: Promise<void> | null;
  /** The clock the server reports in `now`. */
  now: () => number;
  close(): void;
};

function reply(status: number, body: unknown) {
  return { ok: status >= 200 && status < 300, status, json: async () => body };
}

/**
 * The server's push and pull over the same contracts functions it runs,
 * on an in-memory database. A phone test talks to it as to athena.
 */
export function createFakeAthena(
  options: { token?: string; now?: () => number } = {},
): FakeAthena {
  const db: SqliteDb = openSqlite(":memory:");
  migrateCentral(db);
  const token = options.token ?? "t".repeat(40);
  const athena: FakeAthena = {
    db,
    token,
    requests: [],
    offline: false,
    status: null,
    hang: false,
    gate: null,
    now: options.now ?? Date.now,
    close: () => db.close(),
    fetch: async (input, init) => {
      const url = new URL(input);
      athena.requests.push(`${init.method} ${url.pathname}`);
      if (athena.offline) {
        throw new TypeError("Network request failed");
      }
      if (athena.hang) {
        await new Promise<never>((_resolve, reject) => {
          init.signal.addEventListener("abort", () =>
            reject(new DOMException("aborted", "AbortError")),
          );
        });
      }
      if (athena.gate !== null) {
        await athena.gate;
      }
      if (init.headers.authorization !== `Bearer ${token}`) {
        return reply(401, { error: "unauthorized" });
      }
      if (athena.status !== null) {
        return reply(athena.status, { error: "server-error" });
      }
      if (init.method === "POST" && url.pathname === "/push") {
        const parsed = pushRequest.parse(JSON.parse(init.body ?? "null"));
        try {
          const result = recordPush(db, parsed.changes, { now: athena.now });
          return reply(200, { ...result, now: athena.now() });
        } catch (error) {
          if (error instanceof StampAheadError) {
            return reply(422, { error: "stamp-ahead" });
          }
          throw error;
        }
      }
      if (init.method === "GET" && url.pathname === "/pull") {
        const parsed = pullRequest.parse(Object.fromEntries(url.searchParams));
        const { changes, seq } = centralChangesSince(db, parsed.since, parsed.node);
        return reply(200, { changes, seq, now: athena.now() });
      }
      return reply(404, { error: "not-found" });
    },
  };
  return athena;
}
