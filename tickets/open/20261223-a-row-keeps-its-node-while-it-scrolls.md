---
title: A row keeps its node while it scrolls into view
created: 2026-12-23
priority: normal
assignee:
pr:
depends: []
---

## Spec

`boxOf` in `app/e2e/gestures.ts:51-62` wraps
`scrollIntoViewIfNeeded` and `boundingBox` in
`toPass({ timeout: 10_000 })`. Its comment says a render can replace
the node while the scroll waits. The scroll then fails with "not
attached". Every swipe and drag in the suite goes through it, so the
retry hides the render for every gesture spec.

No CI run names this failure, because the `toPass` retries it away.
The comment is the evidence that it happened. The reproduction below
must show it before any fix.

Suspected cause, a guess: a parent remounts the row, or the row's key
changes, while the list settles. A press from a user can land on the
dead node too.

Reproduce on demand: make `boxOf` try once, with no `toPass`. Run the
gesture specs (`pagers`, `reorder`, `planner-drag`, `sheet-drag`) with
`--repeat-each=20 --workers=4`, and count "not attached" errors. A
`MutationObserver` on the row's test id shows which render replaced
it.

Find the render that replaces the node. Keep the node, or wait on the
event that ends that render. Then `boxOf` scrolls once and reads once.

## Acceptance

- [ ] The reproduction fails before the fix, at a recorded rate.
- [ ] Runtime evidence names the render that replaces the node.
- [ ] `boxOf` holds no `toPass`, retry or fixed wait.
- [ ] The same reproduction passes with 0 failures after the fix.

## Outcome

(filled in before moving to done/)
