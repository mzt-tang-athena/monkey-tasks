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

- [ ] The reproduction fails before the fix, at a recorded rate.
- [ ] Runtime evidence names why no sample differed from rest.
- [ ] The same run passes 50 of 50 after the fix.
- [ ] The test still fails when the lift does not shake the source.
- [ ] No retry, raised timeout, `toPass` or fixed wait.

## Outcome

(filled in before moving to done/)
