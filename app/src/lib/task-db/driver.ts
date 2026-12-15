import type { Db, DbValue } from "@monkey-tasks/schemas";

/**
 * The part of an `expo-sqlite` database the port needs. A structural
 * type keeps this file free of the native module, so node tests drive
 * it with a fake built on `node:sqlite`.
 */
export type ExpoHandle = {
  execSync(source: string): void;
  runSync(source: string, ...params: DbValue[]): unknown;
  getFirstSync<T>(source: string, ...params: DbValue[]): T | null;
  getAllSync<T>(source: string, ...params: DbValue[]): T[];
};

/** The pragmas every connection sets before its first statement. */
export const OPEN_PRAGMAS =
  "PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL; PRAGMA busy_timeout=5000;";

/**
 * Give an `expo-sqlite` handle the `Db` port. A transaction takes the
 * write lock at once, like the Node driver, so two writers queue on
 * the busy timeout and never fail at commit. A missing row reads as
 * `undefined`: the contracts check for that, and `expo-sqlite` says null.
 */
export function dbFromExpo(handle: ExpoHandle): Db {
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
      try {
        const result = fn();
        handle.execSync("COMMIT");
        return result;
      } catch (error) {
        handle.execSync("ROLLBACK");
        throw error;
      }
    },
  };
}
