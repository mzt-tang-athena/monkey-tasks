import * as fc from "fast-check";
import { expect, it } from "vitest";
import { propertyRuns } from "@/testing/note-arbitraries";
import { minuteOf, timelineOf, type DoneTask } from "./done";
import {
  FOLD_AT,
  FOLD_GAP_MINUTES,
  foldTimeline,
  NO_FOLDS,
  turnFold,
  type DoneRun,
  type PageItem,
} from "./fold";
import { parseDailyNote } from "./format";

type Change =
  | { kind: "tick"; slot: number }
  | { kind: "untick"; pick: number }
  | { kind: "tick again"; pick: number; slot: number }
  | { kind: "write"; slot: number }
  | { kind: "erase"; pick: number };

type Step = { kind: "draw"; changes: Change[] } | { kind: "tap"; pick: number };

const SLOTS = 30;
const SLOT_MINUTES = 7;

const slot = fc.nat({ max: SLOTS - 1 });

const change: fc.Arbitrary<Change> = fc.oneof(
  { weight: 5, arbitrary: fc.record({ kind: fc.constant("tick" as const), slot }) },
  { weight: 2, arbitrary: fc.record({ kind: fc.constant("untick" as const), pick: fc.nat() }) },
  {
    weight: 1,
    arbitrary: fc.record({ kind: fc.constant("tick again" as const), pick: fc.nat(), slot }),
  },
  { weight: 1, arbitrary: fc.record({ kind: fc.constant("write" as const), slot }) },
  { weight: 1, arbitrary: fc.record({ kind: fc.constant("erase" as const), pick: fc.nat() }) },
);

const step: fc.Arbitrary<Step> = fc.oneof(
  {
    weight: 3,
    arbitrary: fc.record({
      kind: fc.constant("draw" as const),
      changes: fc.array(change, { minLength: 1, maxLength: 6 }),
    }),
  },
  { weight: 1, arbitrary: fc.record({ kind: fc.constant("tap" as const), pick: fc.nat() }) },
);

const visit = fc.array(step, { minLength: 1, maxLength: 24 });

function clock(at: number): string {
  const minute = 18 * 60 + at * SLOT_MINUTES;
  const two = (value: number) => String(value).padStart(2, "0");
  return `${two(Math.floor(minute / 60))}:${two(minute % 60)}`;
}

type Day = { rows: DoneTask[]; written: number[]; nextId: number };

function picked<T>(list: T[], pick: number): T | undefined {
  return list[pick % Math.max(1, list.length)];
}

function applied(day: Day, next: Change): Day {
  const { rows, written, nextId } = day;
  switch (next.kind) {
    case "tick": {
      const id = `t${nextId}`;
      const row = { id, name: id, time: clock(next.slot) };
      return { ...day, rows: [...rows, row], nextId: nextId + 1 };
    }
    case "untick": {
      const gone = picked(rows, next.pick);
      return { ...day, rows: rows.filter((row) => row !== gone) };
    }
    case "tick again": {
      const moved = picked(rows, next.pick);
      const time = clock(next.slot);
      return { ...day, rows: rows.map((row) => (row === moved ? { ...row, time } : row)) };
    }
    case "write":
      return { ...day, written: [...written, next.slot] };
    case "erase": {
      const gone = next.pick % Math.max(1, written.length);
      return { ...day, written: written.filter((_, at) => at !== gone) };
    }
  }
}

function timelineFor({ rows, written }: Day) {
  const note = written.map((at) => `${clock(at)}\n- Line\n`).join("\n");
  const byTime = (a: DoneTask, b: DoneTask) => minuteOf(a.time!) - minuteOf(b.time!);
  return timelineOf(parseDailyNote(note), [...rows].sort(byTime));
}

const runsOf = (page: PageItem[]): DoneRun[] =>
  page.flatMap((item) => (item.kind === "run" ? [item.run] : []));

const rowsOf = (page: PageItem[]): DoneTask[] =>
  page.flatMap((item) =>
    item.kind === "run" ? item.run.rows : item.kind === "done" ? [item.row] : [],
  );

const tickOf = (row: DoneTask) => `${row.id} ${row.time}`;

const openTicks = (page: PageItem[]) =>
  runsOf(page)
    .filter((run) => run.open)
    .flatMap((run) => run.rows.map(tickOf));

const looseTicks = (page: PageItem[]) =>
  page.flatMap((item) => (item.kind === "done" ? [tickOf(item.row)] : []));

function looseStretches(page: PageItem[]): DoneTask[][] {
  const stretches: DoneTask[][] = [[]];
  for (const item of page) {
    const last = stretches[stretches.length - 1];
    const before = last.at(-1);
    if (item.kind !== "done") {
      stretches.push([]);
    } else if (
      before != null &&
      minuteOf(item.row.time!) - minuteOf(before.time!) > FOLD_GAP_MINUTES
    ) {
      stretches.push([item.row]);
    } else {
      last.push(item.row);
    }
  }
  return stretches;
}

it("keeps every line and loose tick the reader has seen as they left it, through any visit", async () => {
  await fc.assert(
    fc.property(visit, (steps) => {
      let day: Day = { rows: [], written: [], nextId: 0 };
      let folds = NO_FOLDS;
      let page: PageItem[] = [];
      for (const now of steps) {
        const before = page;
        const lines = runsOf(before);
        const tapped = now.kind === "tap" ? picked(lines, now.pick) : undefined;
        if (now.kind === "draw") {
          day = now.changes.reduce(applied, day);
        } else if (tapped != null) {
          folds = turnFold(folds, tapped.key);
        }
        const timeline = timelineFor(day);
        ({ page, folds } = foldTimeline(timeline, folds));

        const ticks = timeline.flatMap((item) => (item.kind === "done" ? [item.row] : []));
        expect(rowsOf(page)).toEqual(ticks);
        const again = foldTimeline(timeline, folds);
        expect(again.folds).toBe(folds);
        expect(again.page).toEqual(page);

        const runs = runsOf(page);
        expect(new Set(runs.map((run) => run.key)).size).toBe(runs.length);
        const nextVisit = foldTimeline(timeline, NO_FOLDS).page;
        expect(looseStretches(nextVisit).every((rows) => rows.length < FOLD_AT)).toBe(true);

        const present = new Set(ticks.map(tickOf));
        const wasOpen = lines
          .filter((run) => (run === tapped ? !run.open : run.open))
          .flatMap((run) => run.rows.map(tickOf))
          .filter((tick) => present.has(tick));
        const open = new Set(openTicks(page));
        expect(wasOpen.filter((tick) => !open.has(tick))).toEqual([]);

        const loose = new Set(looseTicks(page));
        const wasLoose = looseTicks(before).filter((tick) => present.has(tick));
        expect(wasLoose.filter((tick) => !loose.has(tick))).toEqual([]);

        for (const line of lines) {
          if (line.rows.some((row) => present.has(tickOf(row)))) {
            expect(runs.find((run) => run.key === line.key)?.open).toBe(
              line === tapped ? !line.open : line.open,
            );
          }
        }
      }
    }),
    propertyRuns,
  );
});
