---
title: A spec's page-wide query finds the live copy alone
created: 2026-12-23
priority: high
assignee:
pr:
depends: []
---

## Spec

Specs fail in strict mode when a page-wide query finds two copies of
one name. The census of 2026-12-23 found this shape on main and on
unrelated branches:

- `app/e2e/specs/sort-default.spec.ts:67` failed 5 CI runs. Main's
  run 47340918637 failed on 2026-12-04.
- Run 49693237328 failed attempt 1, and a rerun of its head passed.
- Runs 50682244888, 50716235883 and 50718029699 failed on branches.
- Each run found two elements for `getByText(/^Today\s+\d+$/)`.
- PR #346 scoped that one call to `pager-live`. Before the change,
  it failed 3 of 10 repeats on Playwright 1.64.1.
- On 1.66.1 it failed 9 of 10, and scoped it passed 80 of 80.
- The specs hold 49 more `sectionHeader(page, ...)` calls in 13
  files, each on the whole page.
- The same shape, fixed one spec at a time:
  `capture-dock.spec.ts:103` found two `Task` dialogs in 23 runs.
  #174 fixed it on 2026-11-19 by reading the name whole.
- Run 50684662711 failed `tab-order.spec.ts:43` in the same way.
  Its query for the Planner tab found two tabs. That branch had
  other failures, so it may not belong here.

Suspected cause, a guess: the pager keeps its neighbour pages mounted
as previews. A sheet stays mounted while it leaves. Both keep their
text and roles in the DOM, so a page-wide query can match two copies.
A screen reader may hear the preview's Today header as well.

Reproduce on demand: restore the page-wide query in
`sort-default.spec.ts:67` and run it with `--repeat-each=10` on the
pinned Playwright. Then run every spec that calls a name helper with
`--repeat-each=10 --workers=4`, and count strict mode violations.

Fix it where the second copy comes from:

- A preview or a leaving sheet may not belong in the accessibility
  tree. Then take it out (`aria-hidden` or `inert`), and check
  TalkBack.
- Make the name helpers take a scope, so a spec cannot query the
  whole page by mistake. `sectionHeader` takes a `Locator`, never a
  `Page`.

## Acceptance

- [ ] The reproduction fails before the fix, at a recorded rate.
- [ ] Runtime evidence names the node behind the second match.
- [ ] No spec calls `sectionHeader` on the whole page, and its type
      refuses a `Page`.
- [ ] Every spec that calls a name helper passes 10 repeats with 4
      workers, with 0 strict mode violations.
- [ ] No retry, raised timeout, `toPass` or fixed wait.

## Outcome

(filled in before moving to done/)
