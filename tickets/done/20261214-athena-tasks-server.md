---
title: athena runs the tasks sync server and the Obsidian copy
created: 2026-12-14
priority: high
assignee: omp
pr: 101
depends: [20261214-contracts-task-sync-core, 20261214-task-import-and-export]
---

## Spec
Pair ticket in `athena-infra`. The server code lives where ADR 0022
of my-home puts services. Follow `compose/livesync`.

- One Node container, one SQLite file, push and pull over HTTP.
- Bind to the tailnet IP only. Bearer token from a 0600 `.env`.
- A healthchecks ping, like LiveSync's.
- Nightly `.backup` of the file, kept 14 days.
- A weekly compaction of the change feed.
- An export timer writes the markdown copy into the athena vault, so
  LiveSync carries it to Obsidian. The job logs any edit to a copy.
  The switch is off in this ticket, because the app still writes the
  task notes. Build the job and prove it on a scratch copy.
- Keep a one-command import for the live vault. Rehearse it on a copy.
  The live import and the export switch run in
  `20261214-tasks-read-from-the-db`.

## Acceptance
- [x] A second client on the tailnet pushes and pulls
- [x] The export job writes marked copies into a scratch folder
- [x] Restoring last night's backup works, on a rehearsal
- [x] The import rehearses on a copy of the vault in a scratch database

## Outcome
athena-infra PR 101 runs the tasks sync server on athena.
ADR `20261215-tasks-sync-server` there records the choices.

- Container `tasks-server` on `100.124.248.125:8790` only.
- Token in `~/services/tasks-server/.env` at 0600.
- Nightly backup kept 14, weekly compaction, pings every minute.
- Export job built. Its switch is off. The vault was never written.
- `scripts/tasks-server-import.sh` imports a vault in one command.
- `verify-athena tasks` passes, and so does a two-client smoke script.

Rehearsal on a copy of `~/vault/main`, scratch database:

- Import: 107 tasks, 1 list, 0 failed. Second run wrote 0 cells.
- A second client pulled and pushed; the server showed its edit.
- Restore after deleting the file: rows equal.
- Compaction: 846 changes to 724, rows equal.
- Export wrote 108 notes to a scratch folder. It logged an edit.

The live import and the export switch run in
`20261214-tasks-read-from-the-db`. That ticket now holds the Obsidian
check. The operator creates three Healthchecks checks by hand.

