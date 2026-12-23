---
title: The motion unit tests run on fake timers
created: 2026-12-23
priority: normal
assignee:
pr:
depends: []
---

## Spec

Vitest specs in `app/src` wait real time for frames and animations:

- `components/motion/pager.test.tsx`: 16, 20 and 400 ms.
- `drag-surface.test.tsx`: 16, 50 and 300 ms.
- `reorder.test.tsx` and `split.test.tsx`: 16, 50 and 500 ms.
- `landing.test.tsx` 100 ms, `celebration.test.tsx` and
  `celebration-reduced.test.tsx` 60 ms, `period-mark.test.tsx` 80 ms,
  `scroll-edge.test.tsx`.
- `features/lists/lists-screen.test.tsx:629` sets
  `spy.tickSettleMs = 3000` "so a slow runner cannot end it first".

No CI failure names one of these yet. Each still bets that the work
ends inside a fixed time. It loses on a loaded runner, and it costs
the full wait on an idle box. 14 test files already use fake
timers.

Suspected cause of a future failure, a guess: Reanimated's web frame
loop runs on real `requestAnimationFrame`. A loaded runner delays
frames past the wait.

Reproduce on demand: run `npx vitest run src/components/motion
src/features/lists` 50 times while 8 busy loops load the CPU, and
record each failure with its test.

Drive time instead of waiting for it: fake timers with
`requestAnimationFrame` faked, then advance them. Where a test waits
for the end of a motion, wait on its settle callback.

## Acceptance

- [ ] A record of the loaded run before the change: its failures, or
      0 in 50 with each file's wait time.
- [ ] No test in `app/src` waits a fixed real time, and no test races
      `tickSettleMs` against the runner.
- [ ] The same loaded run passes 50 of 50 after the change.

## Outcome

(filled in before moving to done/)
