---
title: A stalled machine fails one test, not eighty
created: 2027-01-02
priority: normal
assignee: work-laptop
pr: 427
depends: []
---

## Spec

A full Linux gate on #423 ran while its host lost power and slept. 83
component tests failed in two files. The app was fine.

- `task-editor-drafts.test.tsx`: one case ran 56 s and timed out.
  Then 81 later cases failed, most in about 1.05 s each, with
  `Unable to find role="button" and name "open task"` and an empty
  page.
- `pager.test.tsx`, "commits a swipe once and renders the screen once
  for it": `onPage` was never called, after 3.4 s.

A stall may cost the case that met it. It must not cost the cases
after it. Find what a timed-out case leaves behind, and clean it up
where every component test shares it. Find why the swipe test fails on
a slow machine, and drive its time from the test.

Add no retry, longer timeout, wait or skip.

## Acceptance

- [x] A stall put in by hand reproduces both failures on main
- [x] With the same stall, only the stalled case fails
- [x] A test holds that for an `act`, a wait and a plain promise
- [x] The pager tests read no real clock
- [x] Each file still catches at least three faults in the app
- [x] The ticket fixes or lists the same shapes elsewhere

## Outcome

### The 81 cases after the timeout

Vitest gives up on a case at its limit, but the body runs on. This body
was inside React's `act`. The file's `afterEach` opened a second `act`
before the first one closed. React keeps one count of open `act` calls,
and two that close out of order leave it wrong. From then on React put
every render in a queue and never drew it. Each later case waited a
second for a button on an empty page.

The case was not near its limit. It takes 0.1 to 0.25 s in the same
log. The host slept for 36 minutes during that run.

The fix sits in the shared test setup, so all component tests get it.
`case-runner.ts` knows which case a body belongs to. When the case
fails or times out, its open `act` and `waitFor` calls end, and later
ones throw. `task-editor-drafts.test.tsx` did not change.

With one case of 96 stalled on main, 56 failed. Now only that one fails.
Five stalls gave that result:

- in the body of the case
- in an `act`
- in an `act` that never ends
- in a wait
- in a plain promise

### The swipe

Swipe speed was not the cause. The test drags 180 px, and 80 px is
enough at any speed. Stalls between the moves changed nothing on main.

The page lands after a 220 ms animation, and `waitFor` gives up after
one second. Both ran on the real clock. When a stall ends the second
just as the page lands, `waitFor` looks once before the commit and never
again. A stall put there failed 11 of 20 runs on main. In all 11 the app
had committed the page.

The pager tests now run on a fake clock, which also sets the touch
times. They passed 8 of 8 runs with stalls in every move and in the
landing.

### The same shapes elsewhere

- `lib/motion/progress.test.tsx` failed under a 400 ms stall. Fixed here.
- Five other motion files passed the same stall, so they stay as they are.
- `20261223-unit-tests-drive-time` holds the rest of the real waits.
- The Journal and Inbox tests wait for writes in memory with `waitFor`.
- A long stall can still fail the one Journal case it meets.
- `error-boundary.test.tsx` restores its console spy inside the case.
- That leak changes no later case, because each one sets the spy again.

One limit remains. A timed-out body that waits on a plain timer runs on
until its next `act`, `waitFor` or event. Code right after that timer
can still change a variable the file shares.
