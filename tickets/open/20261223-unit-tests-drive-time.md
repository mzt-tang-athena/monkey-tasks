---
title: The unit tests drive time instead of waiting for it
created: 2026-12-23
priority: normal
assignee:
pr:
depends: []
---

## Spec

On main, 29 Vitest files in `app/src` wait real time with
`setTimeout` inside a promise. #427 drove the clock in `pager.test.tsx`
and `lib/motion/progress.test.tsx`, which failed under a stall. With a
400 ms stall in every wait, `drag-surface`, `reorder`, `split`,
`tap-area` and `day-panes` still passed. The motion files wait for
frames and animations:

- `drag-surface.test.tsx`: 16, 50 and 300 ms.
- `reorder.test.tsx` and `split.test.tsx`: 16, 50 and 500 ms.
- `tab-underline.test.tsx`: 80 and 400 ms.
- `landing`, `celebration`, `celebration-reduced`, `period-mark`,
  `scroll-edge` and `internal/press-cancel`.

Others wait for sheets, presses and the write lane:

- `components/task-row.test.tsx` 400 ms.
- `components/ui/command-pane.test.tsx` 700 ms.
- `components/ui/sheet.test.tsx` 320 ms.
- Files under `features/` (capture, lists, planner, snooze, task
  editor), `lib/motion`, `lib/vault/lane.test.ts`, `stores/tasks`,
  `testing/repro` and `utils/settle-limited.test.ts`.
- `features/lists/lists-screen.test.tsx:630` sets
  `spy.tickSettleMs = 3000` "so a slow runner cannot end it first".

To list them: `git grep -l -E 'new Promise.*setTimeout' --
'app/src/**/*.test.ts*'`.

No CI failure names one of these yet. Each still bets that the work
ends inside a fixed time. It loses on a loaded runner, and it costs
the full wait on an idle box. 14 test files already use fake
timers.

Suspected cause of a future failure, a guess: Reanimated's web frame
loop runs on real `requestAnimationFrame`. A loaded runner delays
frames past the wait.

Reproduce on demand: halve each wait. Then run `npx vitest run` on
the 29 files 50 times while 8 busy loops load the CPU. Record each
failure with its test. A wait that never fails at half its length
did not need a wait.

Drive time instead of waiting for it: fake timers with
`requestAnimationFrame` faked, then advance them. Where a test waits
for a press, a lane or a motion to end, wait on its settle callback.

## Acceptance

- [ ] The halved, loaded run fails before the change, each failure
      recorded with its test.
- [ ] No test in `app/src` waits a fixed real time, and no test races
      `tickSettleMs` against the runner.
- [ ] The full loaded run passes 50 of 50 after the change.

## Outcome

(filled in before moving to done/)
