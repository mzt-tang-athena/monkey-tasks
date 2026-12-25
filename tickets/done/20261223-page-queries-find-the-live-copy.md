---
title: A spec's page-wide query finds the live copy alone
created: 2026-12-23
priority: high
assignee: work-laptop
pr: 361
depends: [20261222-pager-origin-layout-flake]
---

## Spec

Specs fail in strict mode when a page-wide query finds two copies of
one name. The census of 2026-12-23 found this shape on main and on
unrelated branches:

- `app/e2e/specs/sort-default.spec.ts:67` failed 4 CI runs. Main's
  run 47340918637 failed on 2026-12-04.
- Runs 50682244888, 50716235883 and 50718029699 failed on branches.
- Each run found two elements for `getByText(/^Today\s+\d+$/)`.
- PR #346 scoped that one call to `pager-live`. Before the change,
  it failed 3 of 10 repeats on Playwright 1.64.1.
- On 1.66.1 it failed 9 of 10, and scoped it passed 80 of 80.
- On main, 49 `sectionHeader(page, ...)` calls in 14 spec files
  still query the whole page. Two of them sit in
  `sort-default.spec.ts:30-31`.
- The same shape, fixed one spec at a time:
  `capture-dock.spec.ts:103` found two `Task` dialogs in 23 runs.
  #174 fixed it on 2026-11-19 with `exact: true` on the name.
- Run 50684662711 failed `tab-order.spec.ts:43` in the same way.
  Its query for the Planner tab found two tabs. That branch had
  other failures, so it may not belong here.

Suspected cause, a guess: the pager keeps its neighbour pages mounted
as previews while it moves. A sheet stays mounted while it leaves.
Both keep their text and roles in the DOM, so a page-wide query can
match two copies. A screen reader may hear the preview's Today header
as well.

Start after #356 (`20261222-pager-origin-layout-flake`). Its
`openMain` now returns once the list pager rests, with no preview
mounted (`expectPagerAtRest` in `app/e2e/locators.ts`). That may
close the race for specs that query right after `openMain`. A query
that runs while a pager or a sheet moves can still match two copies.

Reproduce on demand, on main after #356: restore the page-wide query
in `sort-default.spec.ts:67` and run it with `--repeat-each=10`. Then
run every spec that calls `sectionHeader`, `row` or `listTab` with
`--repeat-each=10 --workers=4` while 8 busy loops load the CPU. Count
strict mode violations.

Fix it where the second copy comes from:

- A preview or a leaving sheet may not belong in the accessibility
  tree. Then take it out (`aria-hidden` or `inert`), and check
  TalkBack.
- Make `sectionHeader`, `row` and `listTab` take a scope, so a spec
  cannot query the whole page by mistake. `sectionHeader` takes a
  `Locator`, never a `Page`.

## Acceptance

- [x] The reproduction fails before the fix at a recorded rate. Or
      the PR shows #356 closed it: the same run reads 0.
- [x] Runtime evidence names the node behind each second match.
- [x] No spec calls `sectionHeader` on the whole page, and its type
      refuses a `Page`.
- [x] Every spec that calls those helpers passes 10 repeats with 4
      workers under load, with 0 strict mode violations.
- [x] No retry, raised timeout, `toPass` or fixed wait.

## Outcome

After #356, the stress run reads 0. With the page-wide query in
`sort-default.spec.ts:80` restored, 14 specs ran 3710 tests. The
load was 10 repeats, 4 workers and 8 busy loops. Strict mode
violations: 0.

A held drag reproduces the mechanism on demand. While `preview:0`
stands, `getByText(/^Today\s+\d+$/)` finds the live `Today  2` and
the preview's `Today  3` under `list-preview`. The new `pagers.spec`
scenario failed 20 of 20 before the fix and passes 20 of 20 after.

`livePage` in `app/e2e/locators.ts` skips every node under a
`preview:N` cell. `row`, `sectionHeader` and `listTab` take it, so a
`Page` or a `Locator` fails tsc. A codemod moved 527 calls in 34
files. After the fix, 35 specs ran 6520 tests under the same load:
0 strict mode violations.

Not done, outside `app/e2e`: hiding previews from the accessibility
tree. No leaving sheet matched a helper in any run. Two load flakes
in `planner-drag.spec.ts` (`:512` before, `:166` after) are not
strict mode failures. Each needs its own ticket.
