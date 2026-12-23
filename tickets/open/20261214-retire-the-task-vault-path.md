---
title: Retire the task code that wrote notes
created: 2026-12-14
priority: low
assignee:
pr:
depends: [20261214-presses-and-alarms-on-the-db, 20261214-repeats-on-the-db, 20261214-web-build-on-the-db]
---

## Spec
Delete what no task reads or writes any more.

- `patchTaskNote`, the task use of the lane, `findSuccessor` and
  `spawnFileName`.
- Task use of `writeNoteIfUnchanged` and `healDeedKind`.
- Keep the lane, the press file and the read gate. The Journal,
  the Inbox and the alert stores still use them.
- Amend ADR `20261210-how-the-app-writes-the-vault`.
- Update the docs and `docs/reference/write-paths.md`.

## Acceptance
- [ ] No task code imports the writer
- [ ] Lint and tsc pass
- [ ] The docs match the code

## Outcome
(filled in before moving to done/)
