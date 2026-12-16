---
title: Old ring reset runs once and covers every press
created: 2026-12-16
priority: high
assignee: omp
pr:
depends: []
---

## Spec

PR #322 retires the old rings on the first launch.
A review approved it with three follow-ups.

- Two first-launch callers can run the reset at once. A late copy
  can cancel the rings the first rebuild just planned.
  Make the reset single-flight.
- A Snooze press on an old ring skips the reset and does nothing at
  the sheet. It waits for the reset and cancels the ring quietly,
  as Done does.
- A body tap on an old ring opens a task route that says "That note
  is no longer here." It cancels the ring and opens the lists
  screen instead.

## Acceptance

- [ ] Concurrent calls to the reset run its work once.
- [ ] A failed reset clears the shared run, so the next call retries.
- [ ] After success, calls return on the flag with no work.
- [ ] A Snooze press on an old id waits for the reset, cancels the
      ring and opens no sheet.
- [ ] A body tap on an old id cancels the ring and opens the lists
      screen, not a task route.
- [ ] Check the headless press path for the same body-tap issue.

## Outcome
(filled in before moving to done/)
