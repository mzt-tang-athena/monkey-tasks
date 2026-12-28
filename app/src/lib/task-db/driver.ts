import type { Db, DbValue } from "@mzt-tang-athena/schemas";

export type ExpoHandle = {
  execSync(source: string): void;
  runSync(source: string, ...params: DbValue[]): unknown;
  getFirstSync<T>(source: string, ...params: DbValue[]): T | null;
  getAllSync<T>(source: string, ...params: DbValue[]): T[];
};

export const OPEN_PRAGMAS =
  "PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL; PRAGMA busy_timeout=5000;";

export const WEB_PRAGMAS =
  "PRAGMA journal_mode=TRUNCATE; PRAGMA synchronous=NORMAL; PRAGMA busy_timeout=5000;";

// expo-sqlite says null for a missing row. The contracts test for undefined.
// BEGIN IMMEDIATE takes the write lock up front, like the Node driver.
export function dbFromExpo(
  handle: ExpoHandle,
  onCommit?: () => void,
  onRollback?: () => void,
): Db {
  return {
    run(sql, ...params) {
      handle.runSync(sql, ...params);
    },
    get<T>(sql: string, ...params: DbValue[]): T | undefined {
      return handle.getFirstSync<T>(sql, ...params) ?? undefined;
    },
    all<T>(sql: string, ...params: DbValue[]): T[] {
      return handle.getAllSync<T>(sql, ...params);
    },
    transaction<T>(fn: () => T): T {
      handle.execSync("BEGIN IMMEDIATE");
      let result: T;
      try {
        result = fn();
        handle.execSync("COMMIT");
      } catch (error) {
        try {
          handle.execSync("ROLLBACK");
        } catch {}
        onRollback?.();
        throw error;
      }
      try {
        onCommit?.();
      } catch {}
      return result;
    },
  };
}
