---
title: The release smoke checks the task database
created: 2026-12-16
priority: high
assignee: omp
pr: 328
depends: []
---

## Spec

`scripts/release.sh 1.6.0` runs the emulator smoke before it publishes.
The smoke still checks two behaviours the epic removed:

- a tick wrote `completed` into a `Tasks/...md` vault note;
- delete removed notes from `Tasks/`.

In 1.6.0 tasks, lists and deeds live in the app's SQLite database
(ADR 20261214-tasks-live-in-sqlite). Vault notes are a read-only copy
that the server's export job writes. The smoke would fail on a good
build, so the release would stop.

Make the smoke read the database on the emulator. A tick sets the
row's `completed`. Delete marks the row `deleted`. Keep every other
check. List the other places in the verify skill that still assume
vault task writes.

## Acceptance

- [x] The smoke reads the task row, not the vault note, for the tick.
- [x] The smoke reads the rows for delete, not the `Tasks/` folder.
- [x] A 1.6.0 release build passes the changed smoke on the emulator.
- [x] The build under test is 1.6.0, not 1.5.x.
- [x] The Outcome lists the other vault-write assumptions.

## Outcome
The smoke reads the task rows with `sqlite3` on the device.

- A tick sets `completed` on the Groceries row. The vault note
  stays the same, and the smoke says so.
- Delete all completed took the completed rows from 4 to 0 and
  tombstoned the ticked row.
- Every other check holds. Launch, sheet, Journal, Inbox,
  planner, theme, command pane, nav and keyboard all pass.
- Proof: 1.6.0, versionCode 8, x86_64 release build of the merged
  head. 48 PASS, 0 FAIL, on a fresh AVD at port 5562. The logs are
  in `evidence-cutover/release-smoke/`.

Other vault-write assumptions in the verify skill, not fixed here:

- Seven Android journeys read `Tasks/<name>.md` after a tick. The
  open ticket `20261216-android-journeys-read-the-db` queues them.
- Five web journeys read `noteText(page, "Tasks/...")`. They run
  on demand, not in CI or `release.sh`, and this lane did not run
  them. `release.sh` and the other scripts have no task-note reads.
- `features/*.md` and the driver's `note` line still show
  `Tasks/` paths, and fold into the journey ticket.
