---
title: A leaving row passes taps on
created: 2026-12-11
priority: normal
assignee:
pr:
depends: []
---

## Spec

A ticked row leaves the list 320 ms after the last tap (ADR 0034).
A tap aimed at it after that lands on the row that slid into its
place, and ticks that task.

The review of PR #302 saw it on the emulator, in run
`android-20261211-111738`:

- The app dropped one touch at `00:17:54.085` (`instanceHandle is null,
  event of type topTouchStart will be dropped`).
- The burst aimed at "Book train tickets home".
- The row left while the thumb was still tapping.
- The last 3 ticks landed on "Call Mum", the row below it.

No tap of the burst meant "Call Mum". A thumb cannot see the row go.
The row at that spot looks the same, so the tick surprises.

Two ways out. Both are a product call.

1. **The row that slides in gives the tap up.** It ignores a tick for
   a short window after it lands under a recent tap. A tap in that
   window does nothing.
2. **The leaving row keeps its place until taps stop.** The hold
   re-arms on every tap, and the row leaves after a quiet moment. A
   tap after that still hits the row below, so this only helps a
   burst.

The first stops a wrong tick whatever caused the pause. The second
keeps the user's target under the thumb. Pick one before the fix.

## Decision

- Option 1, the row sliding in ignores taps for a short window. (2026-12-16)

## Acceptance

- [ ] ADR 0034's amendment says which rule the app takes.
- [ ] A test puts a tap on a leaving row's place and names the row
      it ticks.
- [ ] A burst ticks no other row, under the rule the app takes.

## Outcome
(filled in before moving to done/)
