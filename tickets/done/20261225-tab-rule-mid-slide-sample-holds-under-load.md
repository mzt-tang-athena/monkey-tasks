---
title: The tab rule mid-slide sample holds under load
created: 2026-12-25
priority: high
assignee: work-laptop
pr: 375
depends: []
---

## Spec

`app/e2e/specs/pagers.spec.ts:393`, "a tab tap three pages away
slides the rule across", failed on CI in the motion project, touch
input. Run 51631573810, job `e2e-web (1)`, on #371's head `6d621b26`,
which does not touch this spec. Failing assertion:

```
Error: the rule is still crossing
expect(received).toBeLessThan(expected)
> 413 | expect(during.x, "the rule is still crossing").toBeLessThan(to.left);
```

The test stops the page clock and taps the Focus tab. It steps the
clock 60 ms, then reads the rule's box and the two tabs' boxes. The
rule had already reached the Focus tab's rule, or passed it.

This is a flake, so the operator's rule holds. Reproduce it on demand,
then fix the root cause. Never add a retry, a raised timeout, a skip
or a fixed wait, and never loosen the assertion.

Reproduce: run the test in the motion project with
`e2e/stress-strict.sh` or a targeted loop while busy loops load the
CPU. Record the failure rate. On a failure, record when each read ran
and where the strip and the rule stood at that moment.

Find the first place the system goes wrong. The spec says it reads
both boxes at the same instant, so the strip's scroll does not matter.
Check whether that holds: the reads are separate round trips, and the
strip scrolls on its own. Check too whether the rule's slide already
ended before the read, as in #371. Fix the test's sampling, or the app
if the app is wrong.

## Acceptance

- [x] The reproduction fails before the fix, at a recorded rate.
- [x] Runtime evidence names why the rule read as past the Focus tab.
- [x] The same run passes after the fix, with the same load.
- [x] The test still fails when the rule jumps instead of sliding.
- [x] No retry, raised timeout, `toPass`, skip or fixed wait.

## Outcome

The test read the rule's box and then each tab's box, in three round
trips. A tap on Focus also starts the strip's smooth scroll. That is a
native browser scroll, so it runs on real time while the page clock
stands still. On a loaded runner it moved between the reads.

Repro: `e2e/stress-strict.sh` on the test in the motion project, with
8 busy loops, 4 workers and 250 repeats. 1 of 500 runs failed with
the CI error. A probe read the strip's scroll with the rule's box. 2
of its 400 runs failed. In both, the strip stood at 234 to 237 px at
the rule read. It stood at 304 to 305 px at the Focus read. That
67 to 71 px scroll beat the rule's 59 px gap to the Focus rule. In
every pass the strip moved 46 px or less between the reads. The rule
stood mid-slide in every run, so its slide had not ended, as it had
in #371.

Fix: `ruleAndTabsInOneRead` reads all three boxes in one page task, so
they share one scroll offset.

After: the same run passed 500 of 500. A probe on the fix ran 100
times. The strip was still scrolling at the read in 40 runs, from 234 px
up. Every run passed. The half swipe test reads its
boxes the same way. Its strip stood still at 59 px through every read
in 100 loaded runs, so that test keeps its reads. With the rule
jumping instead of sliding, the test fails: "the rule is still
crossing".

PR #375.
