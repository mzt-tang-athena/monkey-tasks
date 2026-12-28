---
title: A returned capture without its list lands on Main
created: 2026-12-28
priority: low
assignee:
pr:
depends: [20261227-typed-text-survives-a-new-activity]
---

## Spec

A start opens the Lists tab that a kept capture names (`listOf` in
`app/src/lib/drafts/returning.ts`). When another device removed that
list, the tab falls back to Today. The pill then says Today, and a save
dates the task today. The user typed it on a list with no date.

The pill shows this before the save, and the app loses no text. Main is
the better place to land, because a capture there takes no date.

## Acceptance

- [ ] A capture without its list comes back on Main, with no date.
- [ ] A capture typed on Today still comes back on Today.
- [ ] A list that the first read has not found yet still wins.

## Outcome
