---
title: The planner fast touch drag tint holds under load
created: 2026-12-24
priority: high
assignee: work-laptop
pr: 372
depends: [20261223-page-queries-find-the-live-copy]
---

## Spec

`app/e2e/specs/planner-drag.spec.ts:166`, "a fast touch drag of 200 px
shows no hold tint", failed once under load in the reduced-motion
project. The run held 8 busy loops, 10 repeats and 4 workers over 35
specs. That is 1 failure in 6230 runs. Failing assertion:

```
Expected: < 0.05
Received:   1
> expect(Math.max(...tints)).toBeLessThan(0.05);
```

The test samples the hold tint's opacity each frame during a 200 px
flick. It expects the tint to stay near 0. A reading of 1 means the
hold timer fired and the tint showed. Two readings fit.

- The flick outlasted the hold threshold on a loaded box. A hold is
  then the right answer.
- A fast drag shows the tint when frames arrive late. That is a bug.

This is a flake, so the operator's rule holds. Reproduce it on demand,
then fix the root cause. Never add a retry, a raised timeout or a fixed
wait.

Reproduce: run `planner-drag.spec.ts:166` in the reduced-motion project
with `--repeat-each=50 --workers=4` while 8 busy loops load the CPU.
Record the failure rate. On a failure, keep the trace, the tint samples
and the pointer event times.

Decide from the evidence which case holds.

- If the gesture ran past the hold time, the test measures the box's
  speed. Drive the flick by the page's own clock, so its duration cannot
  stretch.
- If a fast drag shows the tint, the app has a bug a user would hit on a
  slow phone. Fix it in the drag code and keep the test as is.

## Acceptance

- [x] The reproduction fails before the fix, at a recorded rate.
- [x] Runtime evidence says whether the flick outlasted the hold time.
- [x] The same run passes 50 of 50 after the fix.
- [x] A drag that does hold still shows the tint, and a test says so.
- [x] No retry, raised timeout, `toPass` or fixed wait.

## Outcome

Both readings held in part, and each got its own fix.

The flick never outlasted the 300 ms hold. It outlasted the 80 ms
cue. With 16 busy loops and 6 workers, the test failed 7 of 200 in the
reduced-motion project. In all 7, the first touch move reached the
page 133 to 210 ms after touch-down. The tint lit near 102 ms of page
time. Every pass had its move by 122 ms. The page saw a resting
finger, so the test measured the runner. With the app fix below
alone, the same run still failed 9 of 200, for the same reason.

Test fix: `touchFlick` stops the page clock at touch-down and steps it
16 ms before each move and the release. A stalled runner can no
longer stretch the flick in page time.

That exposed the app bug. Reanimated's `withDelay` skips its delay
when reduce motion is on. With reduced motion, the hold tint went to
full on the first frame after touch-down. That frame came 3 ms in,
before any move.
A user who scrolls from a row saw it flash. The flick then failed 200
of 200 under load. Fix: the delay takes `ReduceMotion.Never`, so the
cue waits its 80 ms in both modes.

After both, the 16-loop run passed 200 of 200. The ticket's run passed
300 of 300, with 8 loops, 4 workers, 50 repeats and both projects. A
new test shows a held touch still lights the tint. A tint set at
touch-down fails the flick check in both projects. A tint that never
shows fails the hold check.

PR #372.
