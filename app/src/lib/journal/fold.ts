import { minuteOf, type DoneTask, type TimelineItem } from "@/lib/journal/done";

export const FOLD_AT = 4;
export const FOLD_GAP_MINUTES = 30;

export type Fold = {
  key: number;
  state: "loose" | "closed" | "open";
  from: number;
  to: number;
};

export type Folds = readonly Fold[];

export const NO_FOLDS: Folds = [];

export type DoneRun = { key: number; open: boolean; rows: DoneTask[] };

export type PageItem = TimelineItem | { kind: "run"; run: DoneRun };

type Block = Extract<TimelineItem, { kind: "block" }>;

type Group = { kind: "group"; fold: Fold | null; rows: DoneTask[] };

function minuteAt(row: DoneTask): number {
  return minuteOf(row.time ?? "00:00");
}

function joins(group: Group, fold: Fold | null, minute: number): boolean {
  if (group.fold != null && fold != null) {
    return group.fold === fold;
  }
  return minute - minuteAt(group.rows[group.rows.length - 1]) <= FOLD_GAP_MINUTES;
}

function groupsOf(items: TimelineItem[], folds: Folds): (Block | Group)[] {
  const groups: (Block | Group)[] = [];
  for (const item of items) {
    if (item.kind === "block") {
      groups.push(item);
      continue;
    }
    const minute = minuteAt(item.row);
    const fold = folds.find(({ from, to }) => from <= minute && minute <= to) ?? null;
    const last = groups.at(-1);
    if (last?.kind === "group" && joins(last, fold, minute)) {
      last.rows.push(item.row);
      last.fold ??= fold;
    } else {
      groups.push({ kind: "group", fold, rows: [item.row] });
    }
  }
  return groups;
}

export function foldTimeline(
  items: TimelineItem[],
  folds: Folds,
): { page: PageItem[]; folds: Folds } {
  const groups = groupsOf(items, folds);
  const drawn: Fold[] = [];
  let newKey = Math.max(0, ...folds.map(({ key }) => key)) + 1;
  const page = groups.flatMap((group, at): PageItem[] => {
    if (group.kind === "block") {
      return [group];
    }
    const { fold, rows } = group;
    const holdsFold = (other: Block | Group) =>
      fold != null && other.kind === "group" && other.fold === fold;
    const isLaterPart = groups.slice(0, at).some(holdsFold);
    const hasLaterPart = groups.slice(at + 1).some(holdsFold);
    const first = minuteAt(rows[0]);
    const last = minuteAt(rows[rows.length - 1]);
    const now: Fold = {
      key: fold == null || isLaterPart ? newKey++ : fold.key,
      state: fold?.state ?? (rows.length < FOLD_AT ? "loose" : "closed"),
      from: fold == null || isLaterPart ? first : Math.min(fold.from, first),
      to: fold == null || hasLaterPart ? last : Math.max(fold.to, last),
    };
    const isSame = now.key === fold?.key && now.from === fold.from && now.to === fold.to;
    drawn.push(isSame ? fold : now);
    return now.state === "loose"
      ? rows.map((row) => ({ kind: "done", row }))
      : [{ kind: "run", run: { key: now.key, open: now.state === "open", rows } }];
  });
  const undrawn = folds.filter(
    (fold) => !drawn.some(({ from, to }) => from <= fold.to && fold.from <= to),
  );
  const next = [...drawn, ...undrawn];
  const isSettled = next.length === folds.length && next.every((fold) => folds.includes(fold));
  return { page, folds: isSettled ? folds : next };
}

export function turnFold(folds: Folds, key: number): Folds {
  return folds.map((fold) =>
    fold.key === key ? { ...fold, state: fold.state === "open" ? "closed" : "open" } : fold,
  );
}
