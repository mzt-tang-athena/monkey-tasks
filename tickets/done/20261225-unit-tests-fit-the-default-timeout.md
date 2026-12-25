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
- [x] A rule that stops short fails the pager settle polls
- [x] `scripts/gate.sh full` passes in the Linux VM

## Outcome

None of the 20 tests needed more than 5 s. The slowest was a sweep:
3.2 s at worst over 20 runs under 6 busy loops. The scheduler waited
a full turn of the event loop after every step, about 12,000 turns
per sweep test.

The gate and the end of the app's turn now wake the scheduler at
once. Every trace, violation, text and file list stays byte-identical
over 300 seeds of 15 configs. The sweeps keep 300 seeds. Under 6 busy
loops, the worst of the 20 now takes 0.3 s alone. In the full suite it
takes 0.7 s.

The editor's failed-write row shows within a few renders. Its tests
now use the default waits, and pass 20 of 20 runs under load.

The settle polls in `pagers.spec.ts` and the landing poll in
`planner-period.spec.ts` now compare with `Math.abs`. A rule or mark
that stops short passed before and fails now.

The masking lint still finds 96 older findings. Two open tickets own
most of them, `20261223-unit-tests-drive-time` and
`20261221-e2e-waits-on-events`. The 60 s timeout in
`block-editor.test.tsx` has no ticket yet.
