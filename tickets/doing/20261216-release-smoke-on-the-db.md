---
title: The release smoke checks the task database
created: 2026-12-16
priority: high
assignee: omp
pr:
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

- [ ] The smoke reads the task row, not the vault note, for the tick.
- [ ] The smoke reads the rows for delete, not the `Tasks/` folder.
- [ ] A 1.6.0 release build passes the changed smoke on the emulator.
- [ ] The build under test is 1.6.0, not 1.5.x.
- [ ] The Outcome lists the other vault-write assumptions.

## Outcome
(filled in before moving to done/)
