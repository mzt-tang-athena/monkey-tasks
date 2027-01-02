---
title: A return to the app is a Journal visit
created: 2027-01-02
priority: low
assignee:
pr:
depends: [20270101-quick-ticks-fold-in-the-journal]
---

## Spec

This code is in PR 419, which is not merged.

Quick ticks fold when the Journal first draws them, once for each visit.
A visit ends when the user moves to another tab or page. A return from
the background does not end it. `visit` in
`app/src/features/journal/components/journal-paper.tsx` reads only
`useIsFocused`.

Reproduction: open the Journal, leave the app, let ten quick ticks sync
in, and come back. They stay on their own lines until a tab switch.

A return from the background should count as a visit when no line is in
focus. With a line in focus, nothing on the page may move.

## Acceptance

- [ ] After a return with no line in focus, the fold rule runs again
- [ ] After a return with a line in focus, nothing on the page moves
- [ ] ADR `20270101-quick-ticks-fold-in-the-journal` says what a visit is
- [ ] A test covers both returns

## Outcome

(filled in before moving to done/)
