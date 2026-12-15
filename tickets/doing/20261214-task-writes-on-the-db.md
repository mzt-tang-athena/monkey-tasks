---
title: Tasks write to the database
created: 2026-12-14
priority: high
assignee: omp
pr:
depends: [20261214-tasks-read-from-the-db]
---

## Spec
Move each task write to one database transaction.

- Covers tick, untick, field change and reorder.
- Covers undo, delete, restore and capture.
- Covers editor save, clear done and kind change.
- A write names an end state, as today.
- No vault lane, checked patch or re-read for tasks.
- Fast taps still give way in the task queue.
- The queue stays for the rows on screen and the failure list.
- A drop writes all moved rows in one transaction.
- A rename sets `title`. File names no longer matter.
- A kind change replaces the row and points links at the new id.
- Presses and alarms use the database store in this PR.
- The press file stays until `20261214-presses-and-alarms-on-the-db`.
- A repeat tick uses contracts `tickTask` in this PR.
- The app's spawn rules supply the successor cells.
- The full move stays with `20261214-repeats-on-the-db`.
- Update `docs/write-paths.md`.

## Acceptance
- [ ] Each write has a test that kills the process mid-write
- [ ] The e2e suite passes with the vault read off
- [ ] Fast taps and leaving-row behavior stay green
- [ ] Presses and repeats keep working on the database store
- [ ] Write-paths doc lists the new paths

## Outcome
(filled in before moving to done/)
