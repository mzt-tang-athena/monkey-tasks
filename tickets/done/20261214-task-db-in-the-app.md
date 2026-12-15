---
title: The app opens a task database on the phone
created: 2026-12-14
priority: high
assignee: omp
pr: 310
depends: [20261214-contracts-task-sync-core, 20261214-task-import-and-export]
---

## Spec
Add `expo-sqlite` (ADR needed only if the pick changes). Write the
driver for the `Db` port. The file lives in the app's private folder.
The vault never holds it.

- WAL, `synchronous=NORMAL`. A kill is safe. Power loss may drop the
  last commit.
- Open it from a headless task as well as from a screen. The press
  path needs both.
- A repository returns today's `TaskItem` shape from rows, so screens
  stay as they are. A row's `id` is the row id.
- No screen reads it yet.
- Measure open and read-all on the emulator, with the cold-start
  script. Keep the table in the PR.

## Acceptance
- [ ] Open and read of 107 rows have emulator times
- [ ] A headless task opens it and reads a row
- [ ] Unit tests cover the repository on `node:sqlite`

## Outcome
The app has its task database and a repository over it. No screen
reads it yet.

- `expo-sqlite` 58.0.13, exact. The 58.0.19 prebuilt library calls
  v2 runtime 0.3.0; `expo-modules-core` here loads 0.2.5.
- `expo-build-properties` keeps `SharedObject` subclasses by name,
  because R8 renamed `NativeDatabase`.
- Driver over the `Db` port: WAL, `synchronous NORMAL`, busy timeout,
  `BEGIN IMMEDIATE`.
- `tasks.db` is in the app's private folder. One handle per JS runtime,
  so a screen and a headless task share it.
- `createTaskRepository` returns today's `TaskItem`. Row id is `id`,
  `db:<id>` is `uri`, `<name>.md` is `fileName`.
- `text` is the row's canonical note text. `data`, `body` and
  `errors` come from the vault reader.
- Lists return `{name, uri}`, sorted by name. Broken list rows have no
  shape yet; the read ticket owns them.
- Web: `open.web.ts` throws. The bundle exports and e2e still passes.
  `web-build-on-the-db` owns the driver and headers.
- Probe build: `EXPO_PUBLIC_TASK_DB_PROBE=1`, a no-op otherwise.
- Screen, three cold starts: open 48.4, 15.1, 9.2 ms. Read all 107
  rows 399.5, 173.8, 143.7 ms.
- Headless, three presses: open 8.2, 7.7, 6.4 ms. One row 29.2, 29.3,
  27.4 ms. That read is the cold one in that process.
- Seed: read-only copy of `~/vault/main` gave 107 tasks and 1 list,
  0 failures, 723 cells. The vault was never written.
- 16 unit tests on `node:sqlite`: `driver.test.ts` and
  `db-repository.test.ts`.
- Gate: `scripts/gate.sh full` passed on 1d1a8f61. PR 310.

For `app-sync-client`: call `openTaskDb`, then reuse `Clock`,
`pendingChanges`, `applyPull` and `applyPushResponse` from the
contracts main entry. Keep `./sqlite` and `./vault` out of the app
bundle. The port is synchronous, so a headless push can finish before
the process ends.

For `tasks-read-from-the-db`: use `createTaskRepository`. It drops
`uri`, `fileName` and `text` later, and lists need a rows-only shape.
Web needs a driver before e2e runs on the database.
