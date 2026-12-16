---
title: Old ring reset runs once and covers every press
created: 2026-12-16
priority: high
assignee: omp
pr: 323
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

- [x] Concurrent calls to the reset run its work once.
- [x] A failed reset clears the shared run, so the next call retries.
- [x] After success, calls return on the flag with no work.
- [x] A Snooze press on an old id waits for the reset, cancels the
      ring and opens no sheet.
- [x] A body tap on an old id cancels the ring and opens the lists
      screen, not a task route.
- [x] Check the headless press path for the same body-tap issue.

## Outcome
The reset is single-flight. Callers that overlap share one run.
A failed run frees the next call to retry. A later call returns
on the flag.

A Snooze press on an old id waits for the reset and cancels the
ring with no sheet. A body tap on an old id cancels the ring and
opens the lists screen.

The headless press has no body-tap issue. It runs button presses
only, and Snooze or a body tap give no press there. Nothing opens
a route.

No ADR. The change follows the decision in
`20261214-tasks-live-in-sqlite` and adds no trade-off.
