/**
 * Which project each spec runs in, and why (ticket
 * 20261119-run-motion-free-specs-once).
 *
 * A spec that checks a transition, a spring, a frame or the absence of
 * one runs in both projects, because `reduced-motion` is the other half
 * of that check. Every other spec runs once, in `motion`, and says what
 * it asserts instead. The suite refuses to start when a spec has no
 * mark, so a new spec has to answer the question.
 *
 * A journey named here runs once too, and every other journey runs in
 * both projects.
 */
export type MotionMark = {
  runsIn: "both" | "once";
  why: string;
};

export const marks: Readonly<Record<string, MotionMark>> = {
  "add-button.spec.ts": {
    runsIn: "both",
    why: "reads the button's mid-swipe travel, and that reduce holds it still",
  },
  "board.spec.ts": {
    runsIn: "both",
    why: "the header drop and the group drag, which must land under reduce too",
  },
  "capture-clock.spec.ts": {
    runsIn: "both",
    why: "samples the sheet, scrim and bar every frame, then the reduce path",
  },
  "celebration.spec.ts": {
    runsIn: "both",
    why: "watches the burst per frame, and that reduce paints none",
  },
  "deeds.spec.ts": {
    runsIn: "both",
    why: "opens a deed from a row that animates, and reads the note it writes",
  },
  "motion.spec.ts": {
    runsIn: "both",
    why: "reads the swipe on a stopped clock, then the reduce path",
  },
  "motion-surfaces.spec.ts": {
    runsIn: "both",
    why: "checks the menu entrance and its absence under reduce",
  },
  "pagers.spec.ts": {
    runsIn: "both",
    why: "steps the settle frame by frame and checks the reduce track",
  },
  "planner-day.spec.ts": {
    runsIn: "both",
    why: "the day a route keeps, which must not depend on the motion setting",
  },
  "planner-drag.spec.ts": {
    runsIn: "both",
    why: "samples the ghost per frame, the lift shake and its absence",
  },
  "planner-hide-tasks.spec.ts": {
    runsIn: "both",
    why: "samples the hide frame by frame, then the reduce path",
  },
  "planner-period.spec.ts": {
    runsIn: "both",
    why: "reads the mark's live position mid-swipe, frame by frame",
  },
  "planner-evergreens.spec.ts": {
    runsIn: "both",
    why: "the drop must land under reduce too, and a chip lifts like a row",
  },
  "planner-quests.spec.ts": {
    runsIn: "both",
    why: "the quest mark and the Kind sheet must land under reduce too",
  },
  "planner-split-first-frame.spec.ts": {
    runsIn: "both",
    why: "checks the first painted frame of the split",
  },
  "planner-split.spec.ts": {
    runsIn: "both",
    why: "checks the mid-swipe preview and the month grid's first frame",
  },
  "press.spec.ts": {
    runsIn: "both",
    why: "presses in the row's first layout frame, before its entrance lands",
  },
  "reorder.spec.ts": {
    runsIn: "both",
    why: "checks the tick regroup at 100 and 600 ms, and the reduce path",
  },
  "sheet-drag.spec.ts": {
    runsIn: "both",
    why: "checks the spring back from a short drag",
  },
  "tab-order.spec.ts": {
    runsIn: "both",
    why: "the bar and the pane's order, which do not depend on the motion setting",
  },
  "vault.spec.ts": {
    runsIn: "both",
    why: "checks the tick's wash while the write is slow, and reduce's own",
  },

  "web-db.spec.ts": {
    runsIn: "once",
    why: "the database worker, the sync card and its stored state; no frame",
  },

  "a11y.spec.ts": {
    runsIn: "once",
    why: "names, roles, targets and axe; every read waits for the end state",
  },
  "capture.spec.ts": {
    runsIn: "once",
    why: "the typed phrase's parse and its note, read after the send lands",
  },
  "capture-reference-focus.spec.ts": {
    runsIn: "both",
    why: "where focus lands after the picker closes, which reduce must not change",
  },
  "capture-controls.spec.ts": {
    runsIn: "both",
    why: "the sheet's controls lay out the same under reduce, as one row at 44pt",
  },
  "unsaved.spec.ts": {
    runsIn: "once",
    why: "which message shows, what a press drops and layout boxes; no frame is read",
  },
  "drafts.spec.ts": {
    runsIn: "once",
    why: "which text and screen a start opens on; no frame is read",
  },
  "capture-dock.spec.ts": {
    runsIn: "once",
    why: "layout boxes and focus order on a wide window; no frame is read",
  },
  "commands.spec.ts": {
    runsIn: "once",
    why: "the pane's open and closed states, each polled until it rests",
  },
  "crash-log.spec.ts": {
    runsIn: "once",
    why: "the stored crash report and the text it shares",
  },
  "dock.spec.ts": {
    runsIn: "both",
    why: "reads a row from each home and the note its tick writes, under reduce too",
  },
  "focus-ring.spec.ts": {
    runsIn: "once",
    why: "the focus mark's outline style, drawn at rest",
  },
  "fold.spec.ts": {
    runsIn: "once",
    why: "the Completed group's presence, count and axe; no entrance",
  },
  "gallery.spec.ts": {
    runsIn: "once",
    why: "colors, sizes and axe on every primitive at rest",
  },
  "raster-jobs.spec.ts": {
    runsIn: "once",
    why: "which browser job draws the tiles of a plain page; reduce changes none",
  },
  "hang-report.spec.ts": {
    runsIn: "once",
    why: "the hang report reads threads, timers and frames; reduce changes none",
  },
  "inbox-title.spec.ts": {
    runsIn: "both",
    why: "the title is absent once the tab settles, with and without reduce",
  },
  "inbox-notes.spec.ts": {
    runsIn: "once",
    why: "note text, frontmatter and axe around the composer",
  },
  "inbox-view-search.spec.ts": {
    runsIn: "both",
    why: "a view switch remounts the list, and it must settle under reduce too",
  },
  "journal.spec.ts": {
    runsIn: "both",
    why: "the page a tap opens and the line a Return writes, under reduce too",
  },
  "lists.spec.ts": {
    runsIn: "once",
    why: "tabs, order and chrome at rest; a swiped page is read once landed",
  },
  "network-change.spec.ts": {
    runsIn: "once",
    why: "a boot request that fails and the reload that follows it",
  },
  "planner.spec.ts": {
    runsIn: "once",
    why: "a swipe's landed day, week or month, and what it holds",
  },
  "references.spec.ts": {
    runsIn: "once",
    why: "the picker's matches, the note on disk and the sheet at rest",
  },
  "settings.spec.ts": {
    runsIn: "once",
    why: "the picker's stored choice and the screens it repaints",
  },
  "scroll-edge.spec.ts": {
    runsIn: "once",
    why: "the hairline's opacity and color once it settles",
  },
  "stall-stack.spec.ts": {
    runsIn: "once",
    why: "a debugger pause on a spinning page, which draws nothing",
  },
  "sort-default.spec.ts": {
    runsIn: "both",
    why: "the stored order, which must read the same under reduce",
  },
  "tasks.spec.ts": {
    runsIn: "once",
    why: "row text, the sections it folds into, and the note a tick writes",
  },
  "theme.spec.ts": {
    runsIn: "once",
    why: "palette colors and axe, each polled to its final value",
  },
  "today-list.spec.ts": {
    runsIn: "both",
    why: "the landing tab, its groups and the switch, which must hold under reduce",
  },
};

/** The specs and journeys that run once, in the `motion` project only. */
export const motionFree: string[] = Object.entries(marks)
  .filter(([, mark]) => mark.runsIn === "once")
  .map(([file]) => file)
  .sort();

/** What is wrong with the marks, given the spec files on disk. */
export function markProblems(specs: string[]): string[] {
  return [
    ...specs
      .filter((file) => !(file in marks))
      .map((file) => `${file} has no mark`),
    ...Object.keys(marks)
      .filter((file) => !specs.includes(file))
      .map((file) => `${file} is not a spec here`),
  ];
}

