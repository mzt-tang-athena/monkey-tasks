---
title: Sync recovers from a full disk
created: 2026-12-28
priority: low
assignee: work-laptop
pr: 405
depends: [20261228-the-page-answers-during-a-first-pull]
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

- [x] A web spec runs out of room mid-pull, with the quota as above
- [x] The card says the storage is full, in plain words
- [x] "Sync now" in the same tab works once there is room
- [x] The tasks and the cursor match after each step

## Outcome

The storage layer now hands SQLite an error code instead of letting the
browser's error jump through it. SQLite rolls back by itself. The next
"Sync now" in the same tab works, with nothing to clean up.

In headless Chromium, with 4, 12, 40 and 300 KB of room left, each pull
stopped with the new message. Once there was room, the next sync landed
all 5000 tasks. Before, the card never named the disk. At 4 KB the next
sync then failed with "bad parameter or other API misuse".

A unit test tries every amount of room, 4 KB at a time, on the real
SQLite and storage layer. Each pull lands whole or changes nothing. An
unsent edit stays. The end state matches a browser that never filled.

A second unit test refuses each file change in turn, once or from then
on, and then reloads. It found two faults in the shipped storage layer:

- A refused journal delete put old data over newer data at the next start.
- A first start refused after its first file never opened again.

The work found three more faults, all fixed here:

- The card showed no error when the disk could not take that either.
- With unsent changes, sync then asked the server again without a pause.
- A rollback left the clock in memory ahead of the saved one.

The last two can happen on the phone too. The phone now also says that
its storage is full, in the same words.

No newer `expo-sqlite` has a fix. `wa-sqlite`, where the file comes from,
has none either. The operator can offer it to both. The fourth amendment
of 2026-12-28 in `20261214-tasks-live-in-sqlite` has the reasons.
