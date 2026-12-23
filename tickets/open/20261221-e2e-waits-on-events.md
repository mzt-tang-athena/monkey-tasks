---
title: The web suite waits on events, not time
created: 2026-12-21
priority: normal
assignee:
pr:
depends: []
---

## Spec

Specs in `app/e2e` still wait fixed times with `waitForTimeout`,
from 100 ms to 1500 ms. Examples: `planner-drag.spec.ts:249-394`,
`planner-split-first-frame.spec.ts:50`, `lists.spec.ts:44` and
`planner-split.spec.ts:334`. A fixed wait is too short under load.
It wastes time when the box is idle. It hides the event the test means.

- Wait on an event instead: a test id, a mark, a settled
  animation or a network idle.
- Add a lint rule that refuses `waitForTimeout` in `app/e2e`.

## Acceptance

- [ ] `app/e2e` holds no `waitForTimeout` call.
- [ ] A lint rule refuses a new one.
- [ ] The web suite passes 3 runs in a row with 2 workers.

## 2026-12-23: flake census

At `044a7b20`, `app/e2e` holds 40 `waitForTimeout` calls in 14 files:

- `gestures.ts` 5, `reorder.spec.ts` 7, `pagers.spec.ts` 6.
- `celebration.spec.ts` 6, `planner-drag.spec.ts` 5.
- `add-button.spec.ts` 2, `capture-clock.spec.ts` 2.
- One each in `journal`, `lists`, `motion-surfaces`,
  `planner-split-first-frame`, `planner-split`, `press` and
  `sheet-drag`. The `sheet-drag` one has its own ticket,
  `20261223-sheet-drag-waits-on-the-sheet-at-rest`.

`network-change.spec.ts:115` also waits 300 ms with `setTimeout`.

`gestures.ts:234,293,368,537,574` are 16 ms steps between pointer
moves, to copy a finger's pace. No app event marks them. Pace each
move on the next frame instead, with `page.evaluate(() => new
Promise(requestAnimationFrame))`, or on `page.clock`.

`planner-split-first-frame.spec.ts` throttles the CPU 6x on purpose.
Its `test.slow()` at `:16` and 20 s expects at `:47-49` scale with
that throttle, so they stay. Its 1500 ms wait at `:50` goes.

project-template ticket `20261223-lint-refuses-test-masking` adds a
shared check for the lint rule above. Use it if it lands first.

Reproduce on demand: halve each wait, then run the specs that hold
one with Chrome's CPU throttled 4x. Or run them with 6 workers while
8 busy loops load the CPU. Record each failure with its wait.

- [ ] The halved, loaded run fails before the change, each failure
      recorded with its wait.
- [ ] `network-change.spec.ts:115` waits on an event, and gesture
      steps pace on frames.
- [ ] The full loaded run passes with 0 failures after the change.

## Outcome
