---
title: Repeating tasks are rows
created: 2026-12-14
priority: normal
assignee:
pr:
depends: [20261214-task-writes-on-the-db]
---

## Spec
A tick makes the next occurrence in the same transaction. Its id
comes from the task's id, so two devices that tick make one row.

- Amend ADR 0027 with a dated note.
- Drop `findSuccessor`, the file-name counter and the successor look.
- Untick deletes the next row if nobody edited it.
- Coordinate with `20261130-app-repeats-on-series`. If series rows
  land first, the id comes from the series and the day.

## Acceptance
- [ ] Two devices tick one repeat: one next row after sync
- [ ] The spawn tests pass on rows
- [ ] Untick removes an unedited next row

## Outcome
(filled in before moving to done/)
