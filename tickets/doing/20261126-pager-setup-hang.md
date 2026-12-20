---
title: A pager test hangs in setup under load
created: 2026-11-26
priority: normal
assignee: work-laptop
pr:
depends: []
---

## Spec

In full `pagers.spec.ts` runs, one test sometimes hangs 30 s in
`beforeEach`, at the sort button click. Two lanes saw it on
2026-11-26, a different test each time. It never hit in 120 isolated
runs, and CI saw the same wait time out once on PR #244.

- Reproduce it under two workers with the CPU loaded, and record the
  rate.
- Find the cause: the sort click landing before the toolbar settles,
  or a runner stall.
- Fix the cause. Never raise the timeout.

## Acceptance

- [ ] The report names the rate and the cause.
- [ ] Full pagers runs, two workers, pass with no setup hang.

## Findings

Not reproduced on 2026-11-26. Rates, two workers, CPU loaded:

- Full pagers, 4 busy loops on 4 cores: 8 runs, 0 hangs.
- Full pagers, 10 busy loops, load 15: 2 runs, 0 hangs.
- One unloaded full run: 0 hangs.
- Setup only (goto, Main, sort, Due), 8 busy loops: 300 runs
  (150 per project), 0 hangs.
- About 1,200 setups in all, 0 hangs.

What the two kept records say:

- CI on PR #244: the sort click started and never finished.
- A lane: stuck at "waiting for element to be visible, enabled and
  stable" with the button resolved and visible.
- Both need the page to answer. The stable check and the click ack
  both ride on a frame. The Main tab click had passed already.
- That fits a stalled page or runner.
- A toolbar still settling would not hold a static button
  unstable for 30 s.
- I infer this and have not shown it. No lane kept a hang trace.

Next hang: keep the trace and read the page's last frame time. The
loop scripts are in the lane's evidence folder.

## 2026-12-04: a trace from CI run 47237695505

Main's run 47237695505 failed `[reduced-motion] sheet-drag.spec.ts:60`
at head `976f215`. The trace is in the run's `playwright-report` artifact,
id 15790895981, kept until about 2026-12-11.

- The press is a row press in `openEditor` in `sheet-drag.spec.ts`, not
  the sort button. The pattern reaches past `pagers.spec.ts`.
- The last screencast frame is at 749190.563.
- The click log says "performing click action" on `task-row:Call Mum`
  at 749245.112, a 55 ms gap after that frame.
- No ack came back for that click (callId `sjjw@20794`). The test timed
  out at 778246.
- The page had settled: the action snapshot shows the pager at rest,
  and Playwright's actionability and hit-target checks passed.

This is the first trace of a hang. It matches the stalled-page reading
above: the page stopped drawing frames after the click action started.
It does not name the cause.

## Outcome

(filled in before moving to done/)
