---
title: The vault sim and editor tests fit the default timeout
created: 2026-12-25
priority: normal
assignee: work-laptop
pr:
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

- [ ] project-template's checker finds none of the 20 on this head
- [ ] Each of the 20 tests fits 5 s with margin under 6 busy loops
- [ ] The simulation still catches the mutants it caught before
- [ ] A rule that stops short fails the pager settle polls
- [ ] `scripts/gate.sh full` passes in the Linux VM

## Outcome

(filled in before moving to done/)
