---
title: The app opens a task database on the phone
created: 2026-12-14
priority: high
assignee: omp
pr:
depends: [20261214-contracts-task-sync-core, 20261214-task-import-and-export]
---

## Spec
Add `expo-sqlite` (ADR needed only if the pick changes). Write the
driver for the `Db` port. The file lives in the app's private folder.
The vault never holds it.

- WAL, `synchronous=NORMAL`. A kill is safe. Power loss may drop the
  last commit.
- Open it from a headless task as well as from a screen. The press
  path needs both.
- A repository returns today's `TaskItem` shape from rows, so screens
  stay as they are. A row's `id` is the row id.
- No screen reads it yet.
- Measure open and read-all on the emulator, with the cold-start
  script. Keep the table in the PR.

## Acceptance
- [ ] Open and read of 107 rows have emulator times
- [ ] A headless task opens it and reads a row
- [ ] Unit tests cover the repository on `node:sqlite`

## Outcome
(filled in before moving to done/)
