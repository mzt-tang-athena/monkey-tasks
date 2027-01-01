export type Growth = "none" | "jump" | "slide";

export function growthScroll({
  atEnd,
  lineOpen,
  reducedMotion,
  turned,
}: {
  atEnd: boolean;
  lineOpen: boolean;
  reducedMotion: boolean;
  turned: boolean;
}): Growth {
  if (!atEnd || (turned && !lineOpen)) {
    return "none";
  }
  return lineOpen && !reducedMotion ? "slide" : "jump";
}
