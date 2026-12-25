---
title: The planner drag lift shake holds under load
created: 2026-12-24
priority: high
assignee: work-laptop
pr: 371
depends: [20261223-page-queries-find-the-live-copy]
---

## Spec

`app/e2e/specs/planner-drag.spec.ts:512`, "the source shakes once when
it lifts, with motion on", failed once under load. The run held 8 busy
loops, 10 repeats and 4 workers over 14 specs, in the motion project.
That is 1 failure in 3490 runs. Failing assertion:

```
Expected: true
Received: false
> expect(samples.some((sample) => !restingTransforms.includes(sample))).toBe(true);
```

No sampled transform differed from rest. Either the shake finished
before the 12 samples started, or it began after they ended, or the
lift never ran. Each reading fits a loaded box where a frame lands late.

Start after #361, which touches this spec file.

This is a flake, so the operator's rule holds. Reproduce it on demand,
then fix the root cause. Never add a retry, a raised timeout or a fixed
wait.

Reproduce: run `planner-drag.spec.ts:512` in the motion project with
`--repeat-each=50 --workers=4` while 8 busy loops load the CPU. Record
the failure rate. On a failure, keep the trace and the raw samples.

Find the first place the system goes wrong. Check whether
`sampleTransform` starts after the 400 ms hold has already lifted the
source, so the shake is over. If so, record the shake from the moment
of the press, from the page, with no sampling window to miss. Prove it
with the pointer events and the animation's own timeline, not a guess.

## Acceptance

- [x] The reproduction fails before the fix, at a recorded rate.
- [x] Runtime evidence names why no sample differed from rest.
- [x] The same run passes 50 of 50 after the fix.
- [x] The test still fails when the lift does not shake the source.
- [x] No retry, raised timeout, `toPass` or fixed wait.

## Outcome

The test sampled the shake too late. `press` steps the stopped page
clock 450 ms, and the hold lifts the row at 300 ms. By then 150 ms of
the 180 ms shake had played, before the 12 sample frames began. The
last 30 ms or so played on in real time. A loaded runner let it end
before the first sample.

Repro: `e2e/stress-strict.sh` on the test in the motion project, 8
busy loops, 4 workers, 100 repeats. It failed 13 of 100, then 15 of
100. A recorder started before the press saw 10 or more shake frames
in every failing run. In all 15 failures of the second run, the first
sample came at or after the last shake frame. In every pass it came
before.

Fix: `recordTransforms` starts a page-side frame recorder before the
press. It runs on the page clock. It sees each frame the stopped
clock steps through the hold and the shake, at any runner speed.
The reduced-motion check records the whole lift too. It now fails on a
shake that ignores reduced motion; on main it passed.

After: the same run passed 100 of 100, at a load average near 56.
Removing the shake fails the motion check.

PR #371.
