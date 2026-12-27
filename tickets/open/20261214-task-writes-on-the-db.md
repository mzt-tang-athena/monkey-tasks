---
title: Tasks write to the database
created: 2026-12-14
priority: high
assignee:
pr:
depends: [20261214-tasks-read-from-the-db]
---

## Spec
Move each task write to one database transaction. That covers tick,
untick, field change, reorder and undo, delete, restore, capture,
editor save and clear done.

- A write names an end state, as today.
- An editor save writes only the changed fields
  (`20261228-a-pushed-task-edit-carries-only-the-changed-fields`).
- No lane, no checked patch, no re-read for tasks.
- Fast taps still give way in the vault queue. The queue stays for
  the rows on screen and the failure list.
- A drop writes all its moved rows in one transaction.
- A rename sets `title`. File names no longer matter.
- Update `docs/reference/write-paths.md`.

## Acceptance
- [ ] Each write has a test that kills the process mid-write
- [ ] The e2e suite passes with the vault read off
- [ ] Write-paths doc lists the new paths

## Outcome
(filled in before moving to done/)
