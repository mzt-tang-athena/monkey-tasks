import type { DoneLog } from "@/lib/journal/done";

export type Growth = "none" | "jump" | "slide";

type PageState = { done: DoneLog; session: number };

export type FoldTap = PageState & { overflowed: boolean };

export function grewFromFold(tap: FoldTap | null, now: PageState): boolean {
  return (
    tap != null && (tap.overflowed || (tap.done === now.done && tap.session === now.session))
  );
}

export function growthScroll({
  atEnd,
  lineOpen,
  reducedMotion,
  folded,
}: {
  atEnd: boolean;
  lineOpen: boolean;
  reducedMotion: boolean;
  folded: boolean;
}): Growth {
  if (!atEnd || folded) {
    return "none";
  }
  return lineOpen && !reducedMotion ? "slide" : "jump";
}
