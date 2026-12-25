---
title: The saved sort spec finds its row after a reload
created: 2026-12-23
priority: normal
assignee:
pr:
depends: [20261222-pager-origin-layout-flake]
---

## Spec

`app/e2e/specs/sort-default.spec.ts:78` failed once on CI. Run
49693237328, attempt 1, in the reduced-motion project: after the
reload and `openMain`, `row(page, "Call Mum")` found no element, and
`toBeVisible` timed out. A rerun of the same head passed. Main still
holds the same line 78.

The test saves `monkey-tasks.sort-mode` as `due` in local storage,
reloads, and opens Main again. The row is in the seed, so it should
show in any sort.

Suspected cause, a guess: one of two.

- The pager was still moving after the reload, as #356 found for
  `openMain`. Main's live page had not mounted its rows yet.
- The first read after a reload with a saved sort mode came back
  empty or late. A user would see an empty list too.

Start after #356, since its `openMain` waits for the pager to rest.

Reproduce on demand: run `sort-default.spec.ts:67` with
`--repeat-each=50 --workers=4` in both projects while 8 busy loops
load the CPU. On a failure, keep the trace and the rows the list
query returned.

## Acceptance

- [ ] The reproduction fails before the fix at a recorded rate. Or
      the PR shows #356 closed it: the same run reads 0 in 50.
- [ ] Runtime evidence names why the row was missing.
- [ ] The same run passes 50 of 50 after the fix.
- [ ] No retry, raised timeout, `toPass` or fixed wait.

## Outcome

(filled in before moving to done/)
