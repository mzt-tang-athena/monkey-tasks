---
title: Contracts get the sync core over a small database port
created: 2026-12-14
priority: high
assignee: omp
pr:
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
- [ ] The seven merge scenarios pass as unit tests
- [ ] A killed write leaves both rows or neither, in a test
- [ ] A replayed push and pull change nothing, in a test
- [ ] A stamp a day ahead fails the guard
- [ ] A client 10 minutes slow still loses no later edit, in a test
- [ ] A sync response sets the offset, and the client keeps it

## Outcome
(filled in before moving to done/)
