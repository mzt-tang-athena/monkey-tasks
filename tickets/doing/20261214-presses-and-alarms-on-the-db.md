---
title: Reminder presses and alarms run on the database
created: 2026-12-14
priority: high
assignee: omp
pr:
depends: [20261214-task-writes-on-the-db]
---

## Spec
A press is one transaction, so the press file has no job for tasks.

- A press writes its end state, then clears the notification.
  A kill between the two leaves a ring that a replay ends.
- Notification payloads carry the row id.
- Alarm reconcile reads rows, and runs after the commit.
- Retire the press file and the claim logic for tasks. The alert
  stores keep their own files.
- Prove on the emulator: press, kill, restart.
- Done in PR 2: a press runs on the database store.
- One transaction, and payloads and alarms carry the row id.
- Still open here: the press file and its claim logic.

## Acceptance
- [ ] A killed press leaves the task and its alarms consistent
- [ ] A repeated press changes nothing
- [ ] The press cost has an emulator number

## Outcome
(filled in before moving to done/)
