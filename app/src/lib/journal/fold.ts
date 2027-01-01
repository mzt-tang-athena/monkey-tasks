import { minuteOf, type DoneTask, type TimelineItem } from "@/lib/journal/done";

export const FOLD_AT = 4;
export const FOLD_GAP_MINUTES = 30;

export type DoneRun = { key: string; rows: DoneTask[]; open: boolean };

export type Turns = ReadonlyMap<string, { key: string; open: boolean }>;

export const NO_TURNS: Turns = new Map();

export type PageItem = TimelineItem | { kind: "run"; run: DoneRun };

export function runOf(rows: DoneTask[], turns: Turns): DoneRun | null {
  const turned = rows.flatMap((row) => turns.get(row.id) ?? []);
  if (rows.length < FOLD_AT && turned.length === 0) {
    return null;
  }
  return {
    key: turned[0]?.key ?? rows[0].id,
    rows,
    open: turned.some((turn) => turn.open),
  };
}

export function turnRun(turns: Turns, run: DoneRun): Turns {
  const next = new Map(turns);
  for (const row of run.rows) {
    next.set(row.id, { key: run.key, open: !run.open });
  }
  return next;
}

function joins(before: DoneTask, after: DoneTask, turns: Turns): boolean {
  const gap = minuteOf(after.time ?? "00:00") - minuteOf(before.time ?? "00:00");
  const turn = turns.get(before.id);
  return (
    gap <= FOLD_GAP_MINUTES ||
    (turn != null && turn.key === turns.get(after.id)?.key)
  );
}

function stretchesOf(
  items: TimelineItem[],
  turns: Turns,
): (Extract<TimelineItem, { kind: "block" }> | DoneTask[])[] {
  const stretches: ReturnType<typeof stretchesOf> = [];
  for (const item of items) {
    if (item.kind === "block") {
      stretches.push(item);
      continue;
    }
    const stretch = stretches.at(-1);
    const before = Array.isArray(stretch) ? stretch.at(-1) : undefined;
    if (Array.isArray(stretch) && before != null && joins(before, item.row, turns)) {
      stretch.push(item.row);
    } else {
      stretches.push([item.row]);
    }
  }
  return stretches;
}

export function foldTimeline(items: TimelineItem[], turns: Turns): PageItem[] {
  const keys = new Set<string>();
  return stretchesOf(items, turns).flatMap((stretch): PageItem[] => {
    if (!Array.isArray(stretch)) {
      return [stretch];
    }
    const run = runOf(stretch, turns);
    if (run == null) {
      return stretch.map((row) => ({ kind: "done", row }));
    }
    const key = keys.has(run.key) ? stretch[0].id : run.key;
    keys.add(key);
    return [{ kind: "run", run: { ...run, key } }];
  });
}
