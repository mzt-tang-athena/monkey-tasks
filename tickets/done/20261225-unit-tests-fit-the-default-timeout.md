---
title: The vault sim and editor tests fit the default timeout
created: 2026-12-25
priority: normal
assignee: work-laptop
pr: 381
depends: []
---

## Spec

project-template #41 makes the masking lint flag every per-test
timeout above the 5 s default. That includes one passed through a
constant. Run on main, it finds 20 new findings here:

- 17 tests in `app/src/testing/vault-sim/simulation.test.ts` pass
  `BUDGET = 20_000`.
- 3 tests in
  `app/src/features/task-editor/task-editor-provider.test.tsx` pass
  `15000`, and wait up to 4000 ms per `findBy` inside it.

Do not raise, keep or hide a timeout. Find why each test needs more
than 5 s and fix that. Time each test before and after, at idle and
under 6 busy loops. If a simulation sweep runs fewer seeds, show the
mutants it catches still fail.

The pager settle polls in `app/e2e/specs/pagers.spec.ts` assert
`Math.round(settled.x - target.left) <= 2`. A rule that stops short of
its tab gives a negative gap and passes. Make the check two-sided.

## Acceptance

- [x] project-template's checker finds none of the 20 on this head
- [x] Each of the 20 tests fits 5 s with margin under 6 busy loops
- [x] The simulation sweeps keep their seed count, or the mutants
      they catch still fail
- [x] The sim still runs app work deferred by a turn of the loop
- [x] A rule that stops short fails the pager settle polls
- [x] `scripts/gate.sh full` passes in the Linux VM

## Outcome

None of the 20 tests needed more than 5 s. With main's scheduler,
20 runs under 6 busy loops took 760 ms at worst. An earlier 3.2 s
reading came from a box that other jobs also loaded, past load 20.

A first try woke the scheduler when the app parked. The laptop review
found it ran a whole sim run in one turn of the event loop. App work
deferred by `setImmediate` or a timer then landed after the final
check. This PR reverts that try. New tests hold the reach. A write
that lands again a turn later loses a line on all 300 seeds. Late app
work runs before the next outside step. A third test covers the
64-turn guard. The sweeps keep 300 seeds.

The editor's failed-write row shows within a few renders. Its tests
now use the default waits, and pass 20 of 20 runs under load.

The settle polls in `pagers.spec.ts` and the landing poll in
`planner-period.spec.ts` now compare with `Math.abs`. A rule or mark
that stops short passed before and fails now.

The masking lint still finds 96 older findings. Two open tickets own
most of them, `20261223-unit-tests-drive-time` and
`20261221-e2e-waits-on-events`. The 60 s timeout in
`block-editor.test.tsx` has no ticket yet.
