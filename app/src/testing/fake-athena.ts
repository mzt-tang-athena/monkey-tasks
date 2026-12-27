import {
  centralChangesSince,
  change,
  checkStampAhead,
  migrateCentral,
  pullRequest,
  pushRequest,
  recordPush,
  StampAheadError,
  type Db,
  type Rejection,
} from "@mzt-tang-athena/schemas";
import { openSqlite, type SqliteDb } from "@mzt-tang-athena/schemas/sqlite";
import type { FetchLike } from "@/lib/sync/engine";

const ATHENA_PULL_PAGE = 500;

export type FakeAthena = {
  db: Db;
  fetch: FetchLike;
  token: string;
  requests: string[];
  offline: boolean;
  status: number | null;
  hang: boolean;
  gate: Promise<void> | null;
  legacy: boolean;
  strangers: Rejection[];
  unreadable: unknown[];
  now: () => number;
  close(): void;
};

function reply(status: number, body: unknown) {
  return { ok: status >= 200 && status < 300, status, json: async () => body };
}

function pullPage(db: Db, since: number, node: string) {
  const { changes, seq } = centralChangesSince(db, since, node);
  if (changes.length <= ATHENA_PULL_PAGE) {
    return { changes, seq };
  }
  const page = changes.slice(0, ATHENA_PULL_PAGE);
  const last = page[ATHENA_PULL_PAGE - 1]!;
  const { seq: endOfPage } = db.get<{ seq: number }>(
    "SELECT seq FROM changes WHERE stamp=? AND tbl=? AND row=? AND col=?",
    last.stamp,
    last.table,
    last.row,
    last.column,
  )!;
  return { changes: page, seq: endOfPage };
}

class LegacyRefusal extends Error {}

function legacyPush(db: Db, raw: unknown[], now: () => number) {
  const parsed = change.array().safeParse(raw);
  if (!parsed.success) {
    return reply(400, { error: "bad-push" });
  }
  try {
    for (const record of parsed.data) {
      checkStampAhead(record.stamp, now());
    }
  } catch (error) {
    if (error instanceof StampAheadError) {
      return reply(422, { error: "stamp-ahead" });
    }
    throw error;
  }
  const inside: Db = { ...db, transaction: (fn) => fn() };
  try {
    const { accepted, seq } = db.transaction(() => {
      const result = recordPush(inside, parsed.data, { now });
      if (result.rejected !== undefined) {
        throw new LegacyRefusal();
      }
      return result;
    });
    return reply(200, { accepted, seq, now: now() });
  } catch (error) {
    if (error instanceof LegacyRefusal) {
      return reply(500, { error: "server-error" });
    }
    throw error;
  }
}

export function createFakeAthena(
  options: { token?: string; now?: () => number; db?: SqliteDb } = {},
): FakeAthena {
  const db: SqliteDb = options.db ?? openSqlite(":memory:");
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
    legacy: false,
    strangers: [],
    unreadable: [],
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
        if (athena.legacy) {
          return legacyPush(db, parsed.changes, athena.now);
        }
        const result = recordPush(db, parsed.changes, { now: athena.now });
        const rejected = [...(result.rejected ?? []), ...athena.strangers];
        return reply(200, {
          accepted: result.accepted,
          seq: result.seq,
          now: athena.now(),
          ...(rejected.length === 0 ? {} : { rejected }),
        });
      }
      if (init.method === "GET" && url.pathname === "/pull") {
        const parsed = pullRequest.parse(Object.fromEntries(url.searchParams));
        const { changes, seq } = pullPage(db, parsed.since, parsed.node);
        return reply(200, {
          changes: [...changes, ...athena.unreadable],
          seq,
          now: athena.now(),
        });
      }
      return reply(404, { error: "not-found" });
    },
  };
  return athena;
}
