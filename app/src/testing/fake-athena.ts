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

const PULL_PAGE = 500;

export type FakeAthena = {
  db: Db;
  fetch: FetchLike;
  token: string;
  requests: string[];
  offline: boolean;
  status: number | null;
  hang: boolean;
  gate: Promise<void> | null;
  now: () => number;
  close(): void;
};

function reply(status: number, body: unknown) {
  return { ok: status >= 200 && status < 300, status, json: async () => body };
}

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
      if (init.signal.aborted) {
        throw new DOMException("aborted", "AbortError");
      }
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
        const page = changes.slice(0, PULL_PAGE);
        let nextSeq = seq;
        if (changes.length > PULL_PAGE) {
          const last = page[page.length - 1];
          const row = db.get<{ seq: number }>(
            "SELECT seq FROM changes WHERE stamp=? AND tbl=? AND row=? AND col=?",
            last.stamp,
            last.table,
            last.row,
            last.column,
          );
          nextSeq = row === undefined ? seq : row.seq;
        }
        return reply(200, { changes: page, seq: nextSeq, now: athena.now() });
      }
      return reply(404, { error: "not-found" });
    },
  };
  return athena;
}
