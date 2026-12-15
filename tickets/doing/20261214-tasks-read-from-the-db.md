---
title: Screens read tasks from the database
created: 2026-12-14
priority: high
assignee: omp
pr:
depends: [20261214-task-db-in-the-app, 20261214-task-import-and-export, 20261214-web-build-on-the-db]
---

## Spec
Cut the reads over in two steps, so every PR leaves a working app.

Step 1 is a vault-backed seam. It ships first, with no behavior change.

- `TaskItem` drops `uri`, `fileName` and `text`.
- A task has one stable `id`. Routes, press payloads and rows use it.
- One `TaskStore` interface owns every task read and write.
- A vault-backed store keeps the notes and the lane behind that seam.
- Quests and series gain row columns in contracts first.

Step 2 swaps that store to the SQLite database.

- Screens read tasks, deeds, lists, quests and series rows.
- The vault read for tasks and lists goes. Journal and Inbox keep it.
- Web opens the database with `prepareTaskDb` before the first read.
- E2e seeds and reads the browser database through a hook beside
  `globalThis.__vault`.
- Page reads that cross one megabyte, and group writes in transactions.
- The cached first frame reads the database (ADR
  `20261126-a-cached-first-frame`).
- Compare cold start before and after on the emulator.

The live import, the export switch, the web build copy, the tailscale
serve entry and the release live in `20261215-tasks-cutover`.

## Acceptance
- [ ] `TaskItem` has no `uri`, `fileName` or `text`
- [ ] Routes, press payloads and rows carry the task id
- [ ] Screens read tasks, deeds, lists, quests and series rows
- [ ] The vault read for tasks and lists goes
- [ ] Every screen shows the same tasks as before, per the e2e suite
- [ ] The e2e suite runs on the browser database
- [ ] The cached first frame reads the database
- [ ] Cold-start table is in the PR
- [ ] Journal and Inbox work as before

## Outcome
(filled in before moving to done/)
