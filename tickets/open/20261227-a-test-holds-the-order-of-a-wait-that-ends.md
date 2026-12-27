---
title: A test holds the order of a wait that ends
created: 2026-12-27
priority: low
assignee:
pr:
depends: []
---

## Spec

No test fails when the Journal stops queueing the read that ends a wait.
A review of PR #389 found this.

`endAnsweredWaits` in
`app/src/features/journal/hooks/use-journal-writing.ts` waits for the
saves before it with `await before`. It then reads the note and ends the
wait. Without that line, the read can run beside a save of the same
note. Every journal test still passes.

## Acceptance

- [ ] A test holds a save open while a read finds a wait answered. It
      fails without `await before`.
- [ ] Or the line goes, and the Outcome says why the order cannot matter.

## Outcome
