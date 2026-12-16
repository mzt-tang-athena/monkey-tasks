---
title: A note that fails the import needs a place to show
created: 2026-12-15
priority: medium
assignee:
pr:
depends: [20261214-tasks-read-from-the-db]
---

## Spec
A broken note used to show in the app under Needs repair. A note that
fails the schema never becomes a row, so no screen shows it now.

- The import report lists failed notes. Nothing else does.
- Decide where a failed note shows after the cutover.
- Options: the server's import log, a Settings list, or both.
- The repair notice and `BrokenList` stay in the app, unused.
- Remove them, or feed them from the import report.
- Delete the vault note reader in `task-notes.ts`, `loadTasks` and
  `rowsFromNotes`, which tests still use.
- Tell the user in plain words how a bad note surfaces.

## Acceptance
- [ ] A failed note shows somewhere the user looks
- [ ] Each unused repair path has a source or a delete
- [ ] We delete the vault note reader for tasks

## Outcome
(filled in before moving to done/)
