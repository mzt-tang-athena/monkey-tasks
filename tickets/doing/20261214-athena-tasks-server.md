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
- Load the first state with the import on the live vault.

## Acceptance
- [ ] A second client on the tailnet pushes and pulls
- [ ] The copy appears in Obsidian on the desktop
- [ ] Restoring last night's backup works, on a rehearsal

## Outcome
(filled in before moving to done/)
