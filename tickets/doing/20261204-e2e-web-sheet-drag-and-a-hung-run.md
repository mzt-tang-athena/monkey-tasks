---
title: CI e2e-web, a sheet-drag flake and a run that hit 20 minutes
created: 2026-12-04
priority: normal
assignee: omp
pr:
depends: []
---

## Spec

Two e2e-web failures on CI on 2026-12-04. Neither came from the code
under test.

- **Sheet drag.** Main's run 47237695505, at `976f215`, failed one
  test: `[reduced-motion] sheet-drag.spec.ts:60`, "springs back from a
  short drag". `toBeVisible()` failed. The suite runs with no
  retries, and 652 passed. That head changed only a ticket file.
- **A hung run.** PR #275's run 47259551295 cancelled e2e-web at its
  20 minute cap, after 20m16s. The rerun passed in 14m37s, and a
  normal run takes 13 to 15 minutes.

Find the cause of each. Pull the trace and screenshot from the failed
run first, if the artifacts are still there.

- For the sheet drag, look for a read right after an action with
  no wait on state. Ticket `20261126-pager-specs-flake-on-ci` had one.
- For the hung run, find the test that stalled from the job log.

Never raise a test timeout or the job's `timeout-minutes` to make
either pass.

## Acceptance

- [ ] The sheet-drag failure has a named cause, from its trace.
- [ ] The PR names the test that stalled the cancelled run.
- [ ] Each fix waits on state.
- [ ] No test timeout or `timeout-minutes` goes up.
- [ ] `sheet-drag.spec.ts` passes 20 runs, two workers, both modes.

## Outcome

(filled in before moving to done/)
