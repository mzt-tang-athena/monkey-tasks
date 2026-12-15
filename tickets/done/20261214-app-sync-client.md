---
title: The app pushes and pulls to athena
created: 2026-12-14
priority: high
assignee: omp
pr: 311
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
- [x] Two emulators converge after offline edits
- [x] Airplane mode: writes work, the unsent count shows
- [x] A headless press reaches athena within a minute

## Outcome
The app has its push and pull client. No screen writes the database
yet, so a probe build stands in for the writers.

- Code: `app/src/lib/sync/`. Settings has a Sync section.
- The driver tells a listener after each commit. A write only arms
  a 2 second timer. A later writer needs no call of its own.
- A push waits for two quiet seconds. Pull runs on open and return.
- A failure keeps its reason and a retry time in the db's meta
  table. Backoff runs 5 s, 10 s, doubling to 2 minutes.
- Sync now and the pull on open ignore the backoff.
- A headless press pushes once, with a 10 s timeout, then ends.
- A push goes out 500 changes at a time.
- Server and token live in `expo-secure-store`. Never in the repo.
- The app allows cleartext http, because the server is on the
  tailnet. ADR `20261215-app-sync-client` has the trade-offs.
- Web: `startTaskSync` does nothing and Settings hides the section.

Folded in from the last review:

- `openTaskDb` closes the native handle when the open fails, with
  two tests that fail without the fix.
- The `expo-sqlite` pin is in `expo.install.exclude`, the README
  and an amendment on ADR `20261214-tasks-live-in-sqlite`.
- The reminder-actions journey follows the press that rings out
  first. A failed press now leaves one failure notice in the tray.
  Its retry is the Retry button on the app's failure banner.
- Two stale comments in `alert-actions.ts` and `notifications.ts`.

Proof, on a scratch server (port 8791, own db and token). Athena's
live server was never called. Emulator `monkey-tasks-verify-5582`,
a release APK built with `EXPO_PUBLIC_SYNC_PROBE=1`. The emulator
reaches the host's loopback as `10.0.2.2:8791`.

- One emulator plus a node peer on the contracts functions. Two AVDs
  were not needed. Both ways converged after offline edits. The app's
  later edit won in round 1, the peer's later edit in round 2.
- Airplane mode: the write landed, Settings read "1 change waiting"
  and "Cannot reach the server". Sync now cleared both.
- A stale db on the AVD pushed 723 cells in batches of 500 and 223.
  The first sync then pulled 727 changes.
- Three killed-app presses reached the server in 502, 64 and 92 ms,
  after a 436 ms device clock skew. The limit was a minute.
- `android-reminder-actions.sh` passes with the fixed failed-press
  step, Retry included.
- Evidence: `~/code/monkey-tasks/worktrees/evidence-app-sync-client/`.
- Tests: 65 new or changed in `lib/sync` and `lib/task-db`. The
  whole suite is 2041 tests.

For `web-build-on-the-db`:

- Real `openTaskDb`, `openTaskClock` and `onTaskDbCommit` in
  `open.web.ts`. They are stubs now.
- `config.ts` needs a browser store. `expo-secure-store` has none.
- The server sends no CORS headers. A page needs them or a proxy.
- An https page blocks http calls to the server. Serve one over
  https, or open the page over http on the tailnet.
- Then show `SyncCard` and call `startTaskSync` on web.
