---
title: Tasks write to the database
created: 2026-12-14
priority: high
assignee: omp
pr: 315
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
- [x] Each write has a test that kills the process mid-write
- [x] The e2e suite passes with the vault read off
- [x] Fast taps and leaving-row behavior stay green
- [x] Presses and repeats keep working on the database store
- [x] Write-paths doc lists the new paths

## Outcome
PR 314 wrote the store. PR 315 moved every screen write to it.

- Each write is one transaction. Kill tests land inside every write.
- Tick and untick use contracts `tickTask` and `untickTask`.
- Presses run on the store, in one transaction.
- A kind change replaces the row and points links at the new id.
- A rename sets `title`. Reorder and drop move their rows together.
- Fast taps stay in `VAULT_SCOPE`; the failure list keeps its rows.
- `docs/write-paths.md` lists the new paths.
- The press file stays until `20261214-presses-and-alarms-on-the-db`.

