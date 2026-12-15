---
title: The app pushes and pulls to athena
created: 2026-12-14
priority: high
assignee: omp
pr:
depends: [20261214-task-db-in-the-app, 20261214-athena-tasks-server]
---

## Spec
A client for the push and pull the server serves.

- Push after a write, debounced to two seconds.
- Pull when the app opens and when it returns to the front.
- A press in a headless task pushes once, then ends.
- Backoff on failure. Never block a write on the network.
- A status line in Settings: last sync, unsent count, last error.
- The token lives in app settings, not in the repo.

## Acceptance
- [ ] Two emulators converge after offline edits
- [ ] Airplane mode: writes work, the unsent count shows
- [ ] A headless press reaches athena within a minute

## Outcome
(filled in before moving to done/)
