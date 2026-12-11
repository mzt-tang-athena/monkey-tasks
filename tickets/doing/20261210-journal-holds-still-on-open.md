---
title: The Journal holds still when it opens
created: 2026-12-10
priority: normal
assignee: omp
pr:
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

- [ ] With reduced motion on, the page never animates a scroll.
- [ ] Frames show what the page does as the done log lands.
- [ ] A test opens the Journal before the task store loads.

## Outcome
