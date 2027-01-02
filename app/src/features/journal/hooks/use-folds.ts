import * as React from "react";
import type { TimelineItem } from "@/lib/journal/done";
import { foldTimeline, NO_FOLDS, turnFold, type PageItem } from "@/lib/journal/fold";

export function useFolds(
  items: TimelineItem[],
  visit: string | null,
): { page: PageItem[]; turn: (key: number) => void } {
  const [drawn, setDrawn] = React.useState({ visit, folds: NO_FOLDS });
  const before = drawn.visit === visit ? drawn.folds : NO_FOLDS;
  const { page, folds } = React.useMemo(() => foldTimeline(items, before), [items, before]);
  if (drawn.visit !== visit || drawn.folds !== folds) {
    setDrawn({ visit, folds });
  }
  const turn = (key: number) =>
    setDrawn((now) => ({ ...now, folds: turnFold(now.folds, key) }));
  return { page, turn };
}
