---
title: Measure LiveSync pickup and tap latency on the phone
created: 2026-12-21
priority: normal
assignee:
pr:
depends: []
---

## Spec

Two numbers shape the design, and nobody has measured them on the
phone.

- LiveSync pickup. `docs/reference/livesync.md` says LiveSync sees an app write
  only at the next Obsidian start or manual scan. The ADRs lean on
  this. The claim comes from reading the source. Nobody timed it.
- Tap to correct rows. Startup marks cover cold start only. Nothing
  times a tap, a press or a pull until the rows on screen are right.

- Time an app write to its arrival on the desktop. Time a desktop
  edit to its arrival in the app. Do both with Obsidian open, closed
  and in the background. Record the results in `docs/reference/livesync.md`.
- Add marks from a tap or a press to the rows settling, and a budget
  the release smoke checks.

This needs the phone or the emulator on athena.

## Acceptance

- [ ] `docs/reference/livesync.md` holds measured pickup times for each case.
- [ ] A tap-to-rows mark exists and the smoke prints it.
- [ ] The measurement sets the budget.

## Outcome
