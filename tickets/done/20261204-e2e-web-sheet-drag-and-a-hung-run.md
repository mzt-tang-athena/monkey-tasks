---
title: CI e2e-web, a sheet-drag flake and a run that hit 20 minutes
created: 2026-12-04
priority: normal
assignee: omp
pr: 278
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

- [x] The sheet-drag failure has a named cause, from its trace.
- [x] The PR names what consumed the cancelled run. No test stalled;
      the Chromium install step did.
- [x] The trace rules out a missing wait, so this PR adds none.
- [x] No test timeout or `timeout-minutes` goes up.
- [x] `sheet-drag.spec.ts` passes 20 runs, two workers, both modes.

## Outcome

No app change. One failure was a stalled page, the other a slow apt
mirror.

**Sheet drag.** Run 47237695505's trace shows the 30 s timeout fired in
`openEditor`. It fired at the row press that opens the editor, before
any drag. The trace's last screencast frame is at 749190.563. The click
log says "performing click action" on `task-row:Call Mum` at 749245.112,
a 55 ms gap. No event followed for 29 s, and the click returned only
when the context closed. The page had settled: the action snapshot
shows the pager at rest. `toBeVisible` then failed on a closed page,
which is why the error names it. No read in `sheet-drag.spec.ts` runs
without a wait. The stalled page is the fault ticket
20261126-pager-setup-hang describes. It did not reproduce in 440 runs
under load.

**Hung run.** Run 47259551295 attempt 1 did not hang in a test. Its
`npx playwright install --with-deps chromium` step spent 9m56s on apt
downloads from a slow mirror. One font took 2 min, and mesa took 2 min
47 s. Tests began 10m23s in and reached 640 of 681 at the cap. They ran
faster than the passing rerun. The rerun's same step took 11 s. The job
now installs the cached browser without apt (ADR
20261204-ci-installs-the-cached-browser).

**Wait audit.** The trace rules out a missing wait. The pager rested
and Playwright's actionability and hit-target checks covered the row
press. The old pager race was a raw `boundingBox` read, a different
shape. This PR adds no wait.

Proof: `sheet-drag.spec.ts` 20 repeats, 2 workers, both projects: 440
passed. The full suite rides CI. Gate receipt on the PR.
