---
title: Three browser specs fail only when the app is wrong
created: 2026-12-28
priority: high
assignee: work-laptop
pr: 407
depends: []
---

## Spec

Two browser specs failed once each on CI.

- `drafts.spec.ts`, "a start cut short leaves the draft closed under
  Add". The sheet stayed open. CI run 52257063334.
- `web-db.spec.ts`, "a first pull longer than one page lands and stays
  after a reload". The card still said "Never" after 5 seconds. CI run
  52257518547.

A third failed once in a local run, on the branch of #408.

- `a11y.spec.ts`, axe on "the open capture sheet". It read a label at a
  contrast of 2.43 to 1.

Find each cause and fix it there. Raise no timeout, and add no retry or
skip.

## Acceptance

- [x] Each failure happens on demand on `main`, with CI's own error
- [x] The same force passes with the fix
- [x] The pull spec proves that the tasks land
- [x] A fed change that the app holds back fails its test, unless the
      test asks for it

## Outcome

All three specs were wrong. The app did what it should.

**The draft.** `page.goto` returns at the page's load event, and the app
starts after that. On a slow machine the reload came before the app had
run, so the start it cut short never happened. The next start was then
the first one, and it rightly brought the sheet back. The spec now holds
the page clock and waits until the sheet is back. It reloads before the
app counts the return as settled.

**The pull.** The spec stamped its changes 1 December, and the page
clock says 26 October. The app holds back a change stamped more than a
day ahead. It held back all 600, and no task landed. The spec passed
because the cursor moves either way. The card then read and drew 600
rows. On a slow machine that took longer than 5 seconds. CI's trace
shows the 600 rows.

The feed now takes its stamps from the page clock. The spec reads the
stored tasks from the browser's database file and compares all 600
values. After each test with a feed, the count of held back changes must
be the one the test asked for.

With the right stamps the spec still fails before #399 and passes after
it. That proves #399 with changes that land. #402 makes the pull faster
and does not fix this cause. The old spec still fails on its build with
the processor slowed 16 times.

One limit stays on `main` until #402 lands. The pull itself stops the
page, and a much slower machine can still need over 5 seconds. With the
processor slowed 10 times, 1 of 50 runs did. On #402's build 50 of 50
passed.

`20261228-the-sync-card-stays-quick-with-many-held-back-changes` has the
card's cost for a user.

**The axe scan.** A dialog counts as visible at any opacity. The scan
could start while the capture sheet was still fading in. At half opacity
its label reads 2.34 to 1. A user sees the sheet solid 0.2 seconds after
the press, and it passes at rest. The spec now waits for full opacity,
as the other sheet scans do. No other scan failed with animations 8
times slower.
