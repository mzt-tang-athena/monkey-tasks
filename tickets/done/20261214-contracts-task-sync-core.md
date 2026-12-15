---
title: Contracts get the sync core over a small database port
created: 2026-12-14
priority: high
assignee: omp
pr: 307
depends: [20261214-contracts-task-rows]
---

## Spec
The spike's `core.mjs`, `client.mjs` and `server.mjs` total about
250 lines. Port the merge rules to TypeScript in the contracts repo, so the
app and athena run one copy.

- A narrow `Db` port: `run`, `get`, `all`, `transaction`.
- DDL and migrations for the task, list, clock and log tables.
- `applyCell`: a change wins when its stamp is later.
- `writeCells`: one transaction, one stamp per cell.
- The clock: never goes back, moves past any stamp it sees.
- A guard that refuses a stamp more than a day ahead of the wall
  clock.
- A clock offset: each sync learns the gap to athena's clock. Stamps
  use the corrected time.
- Tests run on `node:sqlite`. Port the spike's seven merge scenarios.

## Acceptance
- [x] The seven merge scenarios pass as unit tests
- [x] A killed write leaves both rows or neither, in a test
- [x] A replayed push and pull change nothing, in a test
- [x] A stamp a day ahead fails the guard
- [x] A client 10 minutes slow still loses no later edit, in a test
- [x] A sync response sets the offset, and the client keeps it

## Outcome
Contracts PR 34 ships the sync core in `@mzt-tang-athena/schemas`
0.9.0. The app keeps its old pin until a ticket needs the shapes.

- `Db` port: `run`, `get`, `all`, `transaction`.
- DDL and migrations for task, list, clock and log tables, plus the
  central change feed.
- `applyCell` merge by later stamp, `cellRuleError` cross-column
  rules, and `writeCells` one transaction with one stamp per cell.
- `Clock` never goes back, refuses a stamp a day ahead of the
  corrected clock, and keeps the offset from sync `now`.
- `tickTask`, `untickTask` and `nextRepeatId` take the caller's parent
  and successor cells. The core owns the id, one transaction, the
  keep rule and the row-rule check. It does not compute a repeat's
  fields. Untick tombstones a successor with no later stamp.
- `recordPush` returns how many changes it stored.
- Push and pull wire schemas. `openSqlite` behind the `./sqlite`
  export.
- Tests on `node:sqlite`: 313 pass, with seven merge scenarios, the
  kill test, replay, guard, offset, slow clock, tick and untick.
  ADR `20261214-task-sync-core`.
- Next: `task-import-and-export` reuses the note mapping and
  `writeCells`. `athena-tasks-server` reuses `openSqlite`, `migrateCentral`,
  `recordPush`, `centralChangesSince`, `compactChanges` and the wire
  schemas. `task-db-in-the-app` implements the `Db` port, and
  `app-sync-client` reuses `pendingChanges`, `applyPull`,
  `applyPushResponse` and the wire schemas.
