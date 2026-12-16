---
title: Reminder presses and alarms run on the database
created: 2026-12-14
priority: high
assignee: omp
pr: 319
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
- [x] A killed press leaves the task and its alarms consistent
- [x] A repeated press changes nothing
- [x] The press cost has an emulator number

## Outcome
PR 319 moves presses and alarms onto the task database.

- `performAlertPress` commits in one transaction, then clears the ring.
- Alarm moves run after the commit and read rows again with `store.rows`.
- The press file, `press-start.ts` and the press key went.
- Row ids ride the notification payloads.
- Alert stores stay: `acked.ts` and `action-failures.ts`.
- Emulator, app open: commit 77 ms, ring clear 233 ms.
- Emulator, app killed: commit 2.26 s, ring clear 2.27 s.
- Kill 1.05 s after tap: row unchanged, ring stayed; replay landed.
- Repeated press: one next row; the second delivery wrote nothing.
- `20261215-delete-undo-rings-again` stays open; its cause is elsewhere.
