import { writeCells, type RowId } from "@monkey-tasks/schemas";
import { openTaskClock, openTaskDb } from "@/lib/task-db/open";

export const syncProbeOn = process.env.EXPO_PUBLIC_SYNC_PROBE === "1";

const PROBE_ROW = "5eed5eed5eed5eed5eed" as RowId;

/**
 * Stands in for the screens that will write the database, so a build
 * made with EXPO_PUBLIC_SYNC_PROBE=1 can prove the sync end to end.
 * Nothing here runs in any other build.
 */
export function writeProbeTitle(): string {
  const db = openTaskDb();
  const clock = openTaskClock();
  const title = `${clock.node} ${Date.now()}`;
  const exists = db.get("SELECT 1 FROM tasks WHERE id=?", PROBE_ROW) !== undefined;
  writeCells(
    db,
    clock,
    "tasks",
    PROBE_ROW,
    exists
      ? { title }
      : { kind: "tasks", name: "Sync probe", created: "2026-12-15", title },
  );
  return title;
}

export function readProbeTitle(): string | null {
  return (
    openTaskDb().get<{ title: string | null }>(
      "SELECT title FROM tasks WHERE id=?",
      PROBE_ROW,
    )?.title ?? null
  );
}

/** A headless press writes before it pushes, as the real presses will. */
export function probePressWrite(): void {
  if (!syncProbeOn) {
    return;
  }
  try {
    console.log(`sync-probe press wrote=${writeProbeTitle()}`);
  } catch (error) {
    console.log(`sync-probe press failed=${String(error)}`);
  }
}

export function probeLog(message: string): void {
  if (syncProbeOn) {
    console.log(`sync-probe ${message}`);
  }
}
