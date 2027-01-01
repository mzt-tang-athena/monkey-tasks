---
title: A stalled machine fails one test, not eighty
created: 2027-01-02
priority: normal
assignee: work-laptop
pr:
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

- [ ] A stall put in by hand reproduces both failures on main
- [ ] With the same stall, only the stalled case fails
- [ ] A test holds that for an `act`, a wait and a plain promise
- [ ] The pager tests read no real clock
- [ ] Each file still catches at least three faults in the app
- [ ] The ticket fixes or lists the same shapes elsewhere

## Outcome

(filled in before moving to done/)
