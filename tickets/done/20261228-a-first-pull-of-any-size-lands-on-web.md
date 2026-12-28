---
title: A first pull of any size lands on the web
created: 2026-12-28
priority: high
assignee: work-laptop
pr: 399
depends: [20261223-sync-card-reads-under-load]
---

## Spec

The PR 398 review found this, and `main` has it too. A first pull of 250
made-up tasks fails in the web app with "Array buffer allocation
failed". 100 tasks work. The next try then says "cannot start a
transaction within a transaction". A reload fails the same way.

Each synchronous call to the database worker makes a new 1 MiB shared
buffer for its answer. One change takes about 23 calls, and one page of
500 changes runs without a pause.

Say what the limit is, who meets it and why a failed pull never
recovers. Then make a pull of any size land.

## Acceptance

- [x] A test fails every time on PR 398's head
- [x] 250, 1000 and 5000 tasks land in the real web app
- [x] An answer longer than the buffer arrives whole or says so
- [x] A pull that fails partway goes on from where it stopped
- [x] No retry, raised timeout or fixed wait

## Outcome

Chrome lets one page hold about 8 GiB of shared buffers. It frees one only
after the page's own code pauses, and a page of 500 changes never pauses.
The 8,191st buffer of 1 MiB was always the last. 320 changes landed and
400 failed, so about 40 tasks with 8 fields each were enough. Headless
Chromium, a visible one and Chrome 159 all did it. Firefox 162 did not.

The pull never recovered for two reasons. The rollback needed a buffer
too, so its transaction stayed open and blocked the next try. A reload
closed it, then failed at the same place. No half pull stayed behind.

The page and its worker now share one buffer, which grows from 1 MiB up
to 64 MiB. A longer answer fails and names its length. The second
amendment of 2026-12-28 in `20261214-tasks-live-in-sqlite` has why reuse
is safe and what we rejected.

Headless Chromium on a laptop. The median of 5 runs for 2 changes a
task, and of 3 runs for 8.

| Tasks | Changes | Before | After | Peak memory after |
| --- | --- | --- | --- | --- |
| 250 | 500 | fails | 0.25 s | 240 MB |
| 1000 | 2000 | fails | 0.85 s | 305 MB |
| 5000 | 10000 | fails | 4.1 s | 377 MB |
| 5000 | 40000 | fails | 17.0 s | 427 MB |

The page holds about 110 MB before the pull. Each page of 500 changes
stops the screen for about 0.22 seconds, almost back to back. The cost is
the number of calls, about 18 microseconds each.

After a refused page or a dropped connection, the next try goes on from
the last whole page. A full disk can still break sync in that tab until a
reload. `20261228-sync-recovers-from-a-full-disk` has that.
