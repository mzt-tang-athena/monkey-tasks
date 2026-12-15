import { type Clock, type Db } from "@monkey-tasks/schemas";
import { PREVIEW_SEEDS, sampleSeed } from "@/lib/vault/sample/seed";
import { parseVaultQuery, seedNames, testHooksOn } from "@/lib/vault/test-hooks";
import { todayIso } from "@/utils/dates";
import { loadNotes, noteFiles, wipeRows, writeNote } from "./db-notes";
import type { StoreHooks } from "./db-store";

export type TaskTestOp = "write" | "create" | "remove";

export type TaskTestApi = {
  files(): Record<string, string>;
  read(path: string): string | null;
  write(path: string, text: string): void;
  putNote(path: string, text: string): void;
  reset(seed: string | Record<string, string>): void;
  setLatency(ms: number): void;
  failNext(op: TaskTestOp, name: string): void;
};

declare global {
  var __tasks: TaskTestApi | undefined;
}

const OPS: readonly TaskTestOp[] = ["write", "create", "remove"];

export function installTaskTestHooks(db: Db, clock: Clock): StoreHooks | undefined {
  if (!testHooksOn()) {
    return undefined;
  }
  const query = parseVaultQuery(globalThis.location?.search ?? "");
  const seedOf = (names: string[]) => sampleSeed(names, todayIso());
  const seeded = db.get("SELECT 1 AS found FROM meta WHERE k='test_seeded'");
  if (seeded === undefined) {
    loadNotes(db, clock, seedOf(query.seeds ?? PREVIEW_SEEDS));
    db.run("INSERT INTO meta(k,v) VALUES('test_seeded','1')");
  }
  let latencyMs = query.latencyMs ?? 0;
  let failing: { op: TaskTestOp; name: string } | null =
    query.fail !== undefined && OPS.includes(query.fail.op as TaskTestOp)
      ? { op: query.fail.op as TaskTestOp, name: query.fail.name }
      : null;
  const files = () => noteFiles(db);
  globalThis.__tasks = {
    files,
    read: (path) => files()[path] ?? null,
    write: (path, text) => writeNote(db, clock, path, text),
    putNote: (path, text) => writeNote(db, clock, path, text, "replace"),
    reset: (seed) => {
      wipeRows(db);
      loadNotes(
        db,
        clock,
        typeof seed === "string" ? seedOf(seedNames(seed)) : seed,
      );
    },
    setLatency: (ms) => {
      latencyMs = ms;
    },
    failNext: (op, name) => {
      failing = { op, name };
    },
  };
  return {
    delay: () =>
      latencyMs > 0
        ? new Promise((resolve) => setTimeout(resolve, latencyMs))
        : Promise.resolve(),
    guard: (op, fileName) => {
      if (failing !== null && failing.op === op && failing.name === fileName) {
        failing = null;
        throw new Error(`${op} failed: ${fileName}`);
      }
    },
  };
}
