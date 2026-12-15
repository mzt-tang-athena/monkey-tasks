import type { Db } from "@monkey-tasks/schemas";

const wrapped = new WeakSet<Db>();

export function nestable(db: Db): Db {
  if (wrapped.has(db)) {
    return db;
  }
  let depth = 0;
  const joined: Db = {
    run: (sql, ...params) => db.run(sql, ...params),
    get: (sql, ...params) => db.get(sql, ...params),
    all: (sql, ...params) => db.all(sql, ...params),
    transaction<T>(fn: () => T): T {
      if (depth > 0) {
        return fn();
      }
      depth += 1;
      try {
        return db.transaction(fn);
      } finally {
        depth -= 1;
      }
    },
  };
  wrapped.add(joined);
  return joined;
}
