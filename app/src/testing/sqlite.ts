import { migrate, type Db, type DbValue } from "@monkey-tasks/schemas";

export type SqliteDb = Db & { close(): void };

type Statement = {
  run(...params: DbValue[]): unknown;
  get<T>(...params: DbValue[]): T | undefined;
  all<T>(...params: DbValue[]): T[];
};

type Database = {
  exec(sql: string): void;
  prepare(sql: string): Statement;
  close(): void;
};

type SqliteModule = {
  DatabaseSync: new (file: string) => Database;
};

const getBuiltin = (
  process as unknown as { getBuiltinModule(id: string): unknown }
).getBuiltinModule;

export function openSqlite(
  file: string,
  options: { sync?: "NORMAL" | "FULL" } = {},
): SqliteDb {
  const { DatabaseSync } = getBuiltin("node:sqlite") as SqliteModule;
  const database = new DatabaseSync(file);
  const sync = options.sync ?? "NORMAL";
  database.exec(
    `PRAGMA journal_mode=WAL; PRAGMA synchronous=${sync}; PRAGMA busy_timeout=5000;`,
  );
  const statements = new Map<string, Statement>();
  const prepare = (sql: string): Statement => {
    let statement = statements.get(sql);
    if (statement === undefined) {
      statement = database.prepare(sql);
      statements.set(sql, statement);
    }
    return statement;
  };
  const port: SqliteDb = {
    run(sql, ...params) {
      prepare(sql).run(...params);
    },
    get<T>(sql: string, ...params: DbValue[]): T | undefined {
      return prepare(sql).get<T>(...params);
    },
    all<T>(sql: string, ...params: DbValue[]): T[] {
      return prepare(sql).all<T>(...params);
    },
    transaction<T>(fn: () => T): T {
      database.exec("BEGIN IMMEDIATE");
      try {
        const result = fn();
        database.exec("COMMIT");
        return result;
      } catch (error) {
        database.exec("ROLLBACK");
        throw error;
      }
    },
    close() {
      statements.clear();
      database.close();
    },
  };
  migrate(port);
  return port;
}
