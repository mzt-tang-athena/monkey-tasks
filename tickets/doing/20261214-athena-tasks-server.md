---
title: athena runs the tasks sync server and the Obsidian copy
created: 2026-12-14
priority: high
assignee: omp
pr:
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
- [ ] A second client on the tailnet pushes and pulls
- [ ] The export job writes marked copies into a scratch folder
- [ ] Restoring last night's backup works, on a rehearsal
- [ ] The import rehearses on a copy of the vault in a scratch database

## Outcome
(filled in before moving to done/)
