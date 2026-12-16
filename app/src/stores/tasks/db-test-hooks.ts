import type { Db, Clock } from "@monkey-tasks/schemas";
import type { StoreHooks } from "./db-store";

export function installTaskTestHooks(_db: Db, _clock: Clock): StoreHooks | undefined {
  return undefined;
}
