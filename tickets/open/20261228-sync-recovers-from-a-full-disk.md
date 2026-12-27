---
title: Sync recovers from a full disk
created: 2026-12-28
priority: low
assignee:
pr:
depends: [20261228-a-first-pull-of-any-size-lands-on-web]
---

## Spec

Only the web build has this, and `main` has it too. Work on
`20261228-a-first-pull-of-any-size-lands-on-web` led to it.

The browser's storage can run out in the middle of a pull. Sync can then
stay broken in that tab after there is room again. Each try fails with
"cannot commit transaction - SQL statements in progress". It can also say
"cannot start a transaction within a transaction". A reload fixes it.
The pull then goes on from its last whole page, and the file is sound.

The cause: a browser throws when a write does not fit. The storage layer
in `expo-sqlite` (`web/wa-sqlite/AccessHandlePoolVFS.js`, `jWrite` and
`jTruncate`) does not catch it. The error jumps out through SQLite's own
code, so SQLite never cleans up. The statement and the transaction stay
open, and the `ROLLBACK` can meet the same error.

It depends on when the space runs out. With 4 or 12 KB of room left the
tab stayed broken. With 40 or 300 KB the write failed in the `COMMIT`,
and the next try in the same tab worked.

Reproduce it in Playwright. Set the quota to the usage plus 4 KB with
CDP's `Storage.overrideQuotaForOrigin`, and pull 500 changes. Then lift
the quota and press "Sync now".

One way: catch the error in the storage layer and return `SQLITE_FULL`
or `SQLITE_IOERR`, so SQLite rolls back by itself. Check first whether
a newer `expo-sqlite` does that. Offer the fix upstream too.

## Acceptance

- [ ] A web spec runs out of room mid-pull, with the quota as above
- [ ] The card says the storage is full, in plain words
- [ ] "Sync now" in the same tab works once there is room
- [ ] The tasks and the cursor match after each step

## Outcome

(filled in before moving to done/)
