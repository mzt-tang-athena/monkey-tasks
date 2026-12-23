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
  `sheet-drag`.

Two more waits on time sit outside `waitForTimeout`:

- `sheet-drag.spec.ts:24-35`: `restingTop` reads the box twice,
  100 ms apart, inside `toPass()`. Wait on the sheet's settled state.
- `network-change.spec.ts:115` waits 300 ms with `setTimeout`.

Reproduce on demand: run the specs above with Chrome's CPU throttled
4x. Or run them with 6 workers while 8 busy loops load the CPU.
Record each failure with its wait.

- [ ] A record of the loaded run before the change.
- [ ] `restingTop` and `network-change.spec.ts:115` wait on events.
- [ ] The same loaded run passes with 0 failures after the change.

## Outcome
