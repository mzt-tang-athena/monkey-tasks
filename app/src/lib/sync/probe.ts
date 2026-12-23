import { writeCells, type RowId } from "@mzt-tang-athena/schemas";
import { openTaskClock, openTaskDb } from "@/lib/task-db/open";

export const syncProbeOn = process.env.EXPO_PUBLIC_SYNC_PROBE === "1";

const PROBE_ROW = "5eed5eed5eed5eed5eed" as RowId;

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
