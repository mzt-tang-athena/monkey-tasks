import { DatabaseSync } from "node:sqlite";
import type { ExpoHandle } from "@/lib/task-db/driver";

type Param = string | number | null;

export function expoHandle(file: string): { handle: ExpoHandle; raw: DatabaseSync } {
  const raw = new DatabaseSync(file);
  const handle: ExpoHandle = {
    execSync: (source) => raw.exec(source),
    runSync: (source, ...params) => raw.prepare(source).run(...params),
    getFirstSync: <T>(source: string, ...params: Param[]) =>
      (raw.prepare(source).get(...params) as T | undefined) ?? null,
    getAllSync: <T>(source: string, ...params: Param[]) =>
      raw.prepare(source).all(...params) as T[],
  };
  return { handle, raw };
}
