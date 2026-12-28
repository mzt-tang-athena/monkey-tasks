---
title: A pushed task edit carries only the changed fields
created: 2026-12-28
priority: high
assignee:
pr:
depends: [20261228-a-task-edit-survives-a-new-activity]
---

## Spec

A task edit goes into the note file alone today. The app sends no task
edit to athena. `20261214-task-writes-on-the-db` changes that.

The server keeps the newest change of each cell. A push of the whole
task gives every cell a new stamp. An old due date would then win over a
newer one from another device. #397 fixed that loss in the note file.

- `saveTaskEdit` already works out the fields that the user changed.
- Write one cell for each of those fields, and no other cell.
- Write the fields that move with them too, such as a repeat rule that a
  new due day changes.
- Retry writes the clashing field alone, with a new stamp.
- Run the `check-sync-model` skill before and after the change.

## Acceptance

- [ ] A new name pushes a change to the name alone.
- [ ] A due date from another device survives a new name here, on both
  devices and on the server.
- [ ] A test covers every pair of fields, as the note file has today.

## Outcome
