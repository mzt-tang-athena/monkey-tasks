---
title: The page answers during a first pull
created: 2026-12-28
priority: high
assignee: work-laptop
pr: 402
depends: [20261228-a-first-pull-of-any-size-lands-on-web]
---

## Spec

A first pull freezes the web app. Each page of 500 changes stops the
screen for about 0.22 seconds, almost back to back. The PR 399 review
saw 5,000 fuller tasks take 16 seconds and 20,000 take 63. One such page
makes about 12,000 calls to the database worker, and waits for each.

Measure the longest pause, the total time and how late a click or a key
lands. Use 250, 1000 and 5000 tasks with 8 fields. Then let the page
answer while the pull lands.

A page of changes still lands whole or not at all. The cursor commits
with the changes it covers. Android shares the sync code, so say what
changes there.

## Acceptance

- [x] No pause over 50 ms in a first pull of 5000 tasks
- [x] A web spec types in the page while a pull lands
- [x] A pull cut off halfway goes on from the last whole page
- [x] The rows, stamps and clock match a pull on the phone
- [x] Android does the same work, and no slower

## Outcome

A pull now lands inside the database worker. The page hands it a whole
page of changes and goes on answering. Before, the page asked for each
step and waited 12,000 times a page.

The target was 50 ms. Past that a tap starts to feel late, and browsers
count a longer pause as a long task.

Headless Chromium on a busy laptop, tasks with 8 fields and random ids.
Old and new builds took turns, 5 runs each. The median, with the range.

| Tasks | Longest pause before | After | Total before | After |
| --- | --- | --- | --- | --- |
| 250 | 400 ms (358-598) | 19 ms (18-27) | 1.6 s | 0.4 s |
| 1000 | 683 ms (549-832) | 22 ms (21-33) | 9.3 s | 2.6 s |
| 5000 | 1031 ms (771-1181) | 34 ms (31-38) | 63 s | 28 s |

At 5000 tasks a tap or a key landed up to 1.2 seconds late. The worst
is now 28 ms. With the processor slowed 4 times, 1000 tasks still
paused once for 61 to 72 ms. Before, that was 1.4 seconds or more.

Storage writes now set the total time. SQLite writes about 100,000 times
for 40,000 changes, at about 0.1 ms each. Fewer calls alone left pauses
of 350 ms, because the page still waited for those writes.

Some things stay as they were:

- Android calls SQLite directly and runs the same steps.
- Sending changes still runs on the page, 500 at a time.
- A write made while a pull lands waits for it. No screen writes yet.

One thing changes for a second tab. It now says that the first one has
the tasks after 2.5 seconds, not at once. That wait lets a quick reload
in the middle of a pull go on without a false message.

The third amendment of 2026-12-28 in `20261214-tasks-live-in-sqlite`
has the reasons. `20261228-long-reads-of-waiting-changes-fit` has the
64 MiB limit on two reads that the PR 399 review found.
