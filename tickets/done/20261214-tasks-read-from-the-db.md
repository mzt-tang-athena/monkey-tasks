---
title: Screens read tasks from the database
created: 2026-12-14
priority: high
assignee: omp
pr: 315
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
- [x] `TaskItem` has no `uri`, `fileName` or `text`
- [x] Routes, press payloads and rows carry the task id
- [x] A press works on a captured and on a spawned task
- [x] The editor refuses a same-length edit made on disk
- [x] Screens read tasks, deeds, lists, quests and series rows
- [x] The vault read for tasks and lists goes
- [x] Every screen shows the same tasks, per the e2e suite
- [x] The e2e suite runs on the browser database
- [x] The cached first frame reads the database
- [x] Cold-start table is in the PR
- [x] Journal and Inbox work as before

## Outcome
PRs 314 and 315 close the move. Contracts 0.11.0 gave quests and series
rows. The SQLite store is the one store screens use.

- Tasks, deeds, quests, series and lists read and write rows.
- We removed the vault task read and the row cache.
- Web opens the database before its first read.
- e2e seeds and reads the browser database through `__tasks`.
- The first frame draws the store's synchronous read.
- Cold start: rows visible 2427 ms after, 2843 ms before. Rows ready
  2421 ms after, 4210 ms before. Five runs on the emulator.
- Journal, Inbox and References keep the vault.
- A broken note never becomes a row. Ticket
  `20261215-failed-notes-need-a-home` decides where it shows.
- Next: `20261214-presses-and-alarms-on-the-db` retires the press
  file; `20261215-tasks-cutover` ships.

