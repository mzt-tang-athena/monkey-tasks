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
comes from the task's id and the next due. Two devices that tick for
one due day make one row. Two due days make two rows.

- Amend ADR 0027 with a dated note.
- Drop `findSuccessor`, the file-name counter and the successor look.
- Untick deletes the next row if nobody edited it.
- Supply the successor cells from the app's spawn rules. Decide
  whether those rules move into contracts, so athena and the plugin
  tick the same way.
- Coordinate with `20261130-app-repeats-on-series`. If series rows
  land first, the id comes from the series and the day.

## Acceptance
- [ ] Two devices tick one repeat for one due day: one next row
- [ ] Two ticks with different next due days make two rows
- [ ] The spawn tests pass on rows
- [ ] Untick removes an unedited next row

## Outcome
(filled in before moving to done/)
