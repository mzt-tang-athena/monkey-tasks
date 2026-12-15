---
title: Undo of a delete schedules the task's rings again
created: 2026-12-15
priority: normal
assignee:
pr:
depends: []
---

## Spec
A delete acks the task's uri and its ring base. An Undo within 20
minutes restores the task, but its ring stays acked, so nothing
schedules it again. Found in the review of the database store PR.

- The provider test for the restore passes by accident. The JSON ack
  store fails to persist under node, so the ack never lands.
- Make that store persist under test, so the test can fail.
- Restore clears the acks of the task it brings back.
- Check the same path on the database store, where the id is the row id.

## Acceptance
- [ ] A restored task rings at its next base after Undo
- [ ] The ack store test persists a record under node
- [ ] The restore test fails without the ack clear

## Outcome
(filled in before moving to done/)
