---
title: The Journal holds still when it opens
created: 2026-12-10
priority: normal
assignee: omp
pr: 298
depends: []
---

## Spec

Open the app and tap Journal at once. The page lays out, then the
done log lands and the page slides about 140 px to its end. That
is a fifth of a phone screen. PR #296 measured it on the web.

The slide animates even with reduced motion on.
`journal-screen.tsx` calls `scrollToEnd(true)` whenever the page
grows after its first layout. `tab-strip.tsx` already reads the
motion setting with `animated: !reduced`.

- Read `useReducedMotion()` before the scroll, as the tab strip
  does.
- Decide if the page should slide at all when the done log lands.
  It could lay out at its end in one frame instead.
- Prove it on the emulator: open the app, tap Journal at once,
  and record frames.

## Acceptance

- [x] With reduced motion on, the page never animates a scroll.
- [x] Frames show what the page does as the done log lands.
- [x] A test opens the Journal before the task store loads.

## Outcome

Fixed in PR #298. A growth of the page lands it at its end in one
frame while no line is open. A done log that lands after the first
layout no longer slides the page. A written line still
follows its end,
and reduced motion makes that follow a jump. The rule is
`growthScroll`, with a unit test. An e2e opens the Journal before the
task store reads. ADR `20261127-journal-tap-to-write` carries the
amendment.

Before: 140 px over 210 ms on the web at 360 by 640, in both motion
projects. The emulator moved 221 px across 4 frames. After: one frame
to the same places. The emulator's `android-journal-done` journey still
holds an open line at 543 while the read lands.

Next: nothing here. A later change to the follow rule runs
`follow.test.ts` and the journal spec.
