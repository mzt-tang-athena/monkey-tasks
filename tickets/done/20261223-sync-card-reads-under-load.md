---
title: The sync card reads its status under load
created: 2026-12-23
priority: normal
assignee: work-laptop
pr: 398
depends: []
---

## Spec

`app/e2e/specs/web-db.spec.ts` failed twice in a full local web suite
for #355. The sync card showed "Unknown" where the test expects
"Never". Both tests pass alone, 7 of 7. No CI run has it yet.

`sync-card.tsx:77` and `:84` show "Unknown" while `useSyncStatus`
has no status, so the card had not read the database yet.

Suspected cause, a guess: one of two, and the fix differs.

- Slow: under load, the database worker opens or answers after the
  5 s expect timeout. Then find what makes the first read slow.
- Stuck: the first read fails or never returns, and the card stays on
  "Unknown" for good. A user would see that too, so fix the app.

Reproduce on demand: run `web-db.spec.ts` with `--repeat-each=20
--workers=6` while 8 busy loops load the CPU. Log the worker's open
and first read times, and whether the status ever arrives.

## Acceptance

- [x] The reproduction fails before the fix, at a recorded rate.
- [x] Runtime evidence says slow or stuck, and names the cause.
- [x] The same reproduction passes with 0 failures after the fix.
- [x] No retry, raised timeout, `toPass` or fixed wait.

## Outcome

Neither slow nor stuck. The page gave up on a healthy worker.

`expo-sqlite` 58.0.13 waits one million loop turns for each answer, about
20 ms on a fast laptop. In a logged failure the page gave up at 23.0 ms.
The worker finished the same statement at 23.4 ms, 19.7 ms of it in
storage writes. The card then showed "Unknown" with the error "Sync
operation timeout". The spec reads only the first line, so nobody saw
the error.

A desktop user can meet it. A phone can't, because Android calls SQLite
directly.

The page now waits by the clock, up to 15 seconds. After one timeout it
ends the worker, and later calls fail at once. It also reports a worker
script that fails to load, and a failed commit keeps its own error. The
amendment of 2026-12-28 in `20261214-tasks-live-in-sqlite` has the
options we rejected.

Each run starts a fresh server. The two builds ran in turn, on one
laptop, with the same specs and no retries.

| `web-db.spec.ts` | main | fixed |
| --- | --- | --- |
| `-g "Settings shows" --repeat-each=10 --workers=10` | 25 of 40 runs failed | 0 of 40 |
| `--repeat-each=5` | 7 of 60 runs failed | 0 of 60 |

At main's short rate, 40 clean runs by luck have a chance near 1 in
10^17. The recipe with 8 busy loops was weaker: 1 of 6 runs failed. A
cold start with many pages at once shows it best.

Two new specs fail every time on main. One delays the worker's first
answer by a second, and the other blocks the worker script. Two more
hang the worker, during the open and after it.

A worker that hangs in its first, asynchronous call still shows no
error. `20261228-a-database-that-never-opens-says-so` has that.
