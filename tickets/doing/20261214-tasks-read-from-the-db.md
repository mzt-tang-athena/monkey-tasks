---
title: Screens read tasks from the database
created: 2026-12-14
priority: high
assignee: omp
pr:
depends: [20261214-task-db-in-the-app, 20261214-task-import-and-export, 20261214-web-build-on-the-db]
---

## Spec
Cut the reads over in two PRs, so every PR leaves a working app.

PR 1 is a vault-backed seam. It changes no behavior.

- `TaskItem` drops `uri`, `fileName` and `text`.
- The store gives each task its id. The vault uses the note uri.
- A caller never picks an id. `create` returns the landed row.
- A pending id shows only until its write lands.
- Alarms, presses, acks and failures hold the landed id.
- The editor saves against a hash of the whole note.
- One `TaskStore` interface owns every task read and write.
- A vault store keeps the notes and the lane behind it.
- A deleted task carries a snapshot only its store can read.

PR 2 swaps that store to the SQLite database.

- Step one is contracts: add quest and series row columns.
- Land that before any screen reads those rows.
- Row ids come from contracts (`noteRowId`, `nextRepeatId`).
- Screens read tasks, deeds, lists, quests and series rows.
- The vault read for tasks and lists goes.
- Journal and Inbox keep their vault read.
- Web opens the database with `prepareTaskDb` before a read.
- E2e seeds and reads the browser database through a hook.
- The hook sits beside `globalThis.__vault`.
- Page reads that cross one megabyte.
- Group writes go in transactions.
- The cached first frame reads the database.
- See ADR `20261126-a-cached-first-frame`.
- Compare cold start before and after on the emulator.

The live import, the export switch and the web build copy live in
the ticket `20261215-tasks-cutover`. The tailscale serve entry and
the release live there too.

## Acceptance
- [ ] `TaskItem` has no `uri`, `fileName` or `text`
- [ ] Routes, press payloads and rows carry the task id
- [ ] A press works on a captured and on a spawned task
- [ ] The editor refuses a same-length edit made on disk
- [ ] Screens read tasks, deeds, lists, quests and series rows
- [ ] The vault read for tasks and lists goes
- [ ] Every screen shows the same tasks, per the e2e suite
- [ ] The e2e suite runs on the browser database
- [ ] The cached first frame reads the database
- [ ] Cold-start table is in the PR
- [ ] Journal and Inbox work as before

## Outcome
(filled in before moving to done/)
