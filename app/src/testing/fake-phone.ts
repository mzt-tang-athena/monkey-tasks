import {
  Clock,
  readTaskRow,
  writeCells,
  type Db,
  type RowId,
  type TaskRowPatch,
} from "@monkey-tasks/schemas";
import { openSqlite } from "@monkey-tasks/schemas/sqlite";
import type { SyncConfig } from "@/lib/sync/engine";
import { createSyncService, type SyncService } from "@/lib/sync/service";
import type { FakeAthena } from "./fake-athena";

/** A clock and timers the test moves by hand. */
export function createFakeTime(start = 1_800_000_000_000) {
  let current = start;
  let next = 1;
  const queue: { id: number; at: number; fn: () => void }[] = [];
  return {
    now: () => current,
    setTimer(fn: () => void, ms: number) {
      const id = next++;
      queue.push({ id, at: current + ms, fn });
      return () => {
        const at = queue.findIndex((entry) => entry.id === id);
        if (at >= 0) {
          queue.splice(at, 1);
        }
      };
    },
    /** Timers waiting, with the milliseconds until each fires. */
    pending: () => queue.map((entry) => entry.at - current).sort((a, b) => a - b),
    /** Move time on, firing each timer that comes due in order. */
    advance(ms: number) {
      const target = current + ms;
      for (;;) {
        queue.sort((a, b) => a.at - b.at);
        const due = queue[0];
        if (due === undefined || due.at > target) {
          break;
        }
        queue.shift();
        current = due.at;
        due.fn();
      }
      current = target;
    },
  };
}

export type FakeTime = ReturnType<typeof createFakeTime>;

export type FakePhone = {
  db: Db;
  clock: Clock;
  service: SyncService;
  config: { value: SyncConfig | null };
  write(id: RowId, patch: TaskRowPatch): void;
  title(id: RowId): string | null | undefined;
  close(): void;
};

/** One phone: its own database and clock, syncing to `athena`. */
export function createFakePhone(
  node: string,
  athena: FakeAthena,
  time: FakeTime,
  offsetMs = 0,
): FakePhone {
  const db = openSqlite(":memory:");
  const clock = new Clock(db, node, { now: () => time.now() + offsetMs });
  const config = {
    value: { url: "http://athena.test", token: athena.token } as SyncConfig | null,
  };
  const service = createSyncService({
    db,
    clock,
    config: () => config.value,
    fetch: athena.fetch,
    now: () => time.now() + offsetMs,
    setTimer: time.setTimer,
  });
  return {
    db,
    clock,
    service,
    config,
    write: (id, patch) => writeCells(db, clock, "tasks", id, patch),
    title: (id) => readTaskRow(db, id)?.title,
    close: () => {
      service.stop();
      db.close();
    },
  };
}

/** Let promise chains settle: a timer-started run has no promise to await. */
export async function settle(): Promise<void> {
  for (let turn = 0; turn < 20; turn++) {
    await new Promise<void>((resolve) => setImmediate(resolve));
  }
}
