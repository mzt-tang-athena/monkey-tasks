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

## Outcome
