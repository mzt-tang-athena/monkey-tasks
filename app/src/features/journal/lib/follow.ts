export type Growth = "none" | "jump" | "slide";

export function growthScroll({
  atEnd,
  lineOpen,
  reducedMotion,
}: {
  atEnd: boolean;
  lineOpen: boolean;
  reducedMotion: boolean;
}): Growth {
  if (!atEnd) {
    return "none";
  }
  return lineOpen && !reducedMotion ? "slide" : "jump";
}
