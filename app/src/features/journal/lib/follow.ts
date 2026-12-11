/**
 * What the page asks its scroller to do when the content grows. The
 * page holds its end, so a reader who scrolled up keeps their place.
 * Before a line is open the page is not following a thumb: a log that
 * lands under it lays the page out at its end in one frame, not in a
 * slide the reader never asked for. A line being written follows its
 * end, and the system's motion setting decides whether that shows
 * movement (ADR 20261127-journal-tap-to-write).
 */
export type Growth = "none" | "jump" | "slide";

export function growthScroll({
  stick,
  line,
  reduced,
}: {
  /** The reader sits at the page's end. */
  stick: boolean;
  /** A line is open on the page. */
  line: boolean;
  /** The system asks for less motion. */
  reduced: boolean;
}): Growth {
  if (!stick) {
    return "none";
  }
  return line && !reduced ? "slide" : "jump";
}
