---
title: Deeds move into the database
created: 2026-12-14
priority: normal
assignee: omp
pr: 318
depends: [20261214-task-writes-on-the-db]
---

## Spec
The operator said yes on 2026-12-14. A deed is a task with a status.
The 20 notes make 41 links to deeds by name. They sit in Journal,
Notes, References and Agents.

- Import deeds. The read-only copy adds them here, so no note has
  two writers.
- Export keeps deed names, so every link resolves.
- The deed board reads rows.
- Check `20261124-deed-vault-tidy` and `Dock/` first.

## Acceptance
- [x] The deed board shows all 61 deeds from rows
- [x] All 41 links still resolve in Obsidian

## Outcome
Deeds move into the database and the copy (PR 318).

- Import of a vault copy: 418 notes made 108 rows, 0 failed.
- That is 107 task rows (61 deeds) and 1 list row.
- Export with `--adopt` wrote 108 notes, 61 under `Deeds/`.
- A second export wrote 0 notes and removed 0.
- All 41 deed links from 20 notes resolve by name after the export.
- The Board showed 61 deed cards on the emulator, pulled from rows.
- Folders stay `Deeds/`, `Tasks/` and `Tasks/Lists/` until the Dock move.
- athena-infra PR 103 added a deed export test and a runbook line.
- Cutover: import, then the first export with `--adopt`. It writes
  deeds under `Deeds/` with the marker. The Dock move changes one
  contracts constant later.
- Base bug, not fixed: the web build first pull fails at 723 changes
  with `Array buffer allocation failed` (ticket
  `20261216-web-pull-runs-out-of-shared-memory`).
