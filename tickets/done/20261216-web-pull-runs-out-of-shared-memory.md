---
title: The web build pull runs out of shared memory
created: 2026-12-16
priority: high
assignee: omp
pr: 320
depends: []
---

## Spec
Found on the epic branch on 2026-12-16, not fixed here.

A fresh web build syncs to a scratch server. The server holds the 108
rows that the import makes, or 723 changes. The first pull fails.
Settings shows `Array buffer allocation failed`.

Cause: `expo-sqlite` on web makes one 1 MB `SharedArrayBuffer` for
every synchronous call. The pull calls 3,785 statements in one
transaction. A transferred buffer is not freed while the worker stays
idle. On this box the allocation fails near 8,000 buffers. That is
the `/dev/shm` size. A smaller feed of 61 rows pulls fine.

The cutover ticket starts the web build on a full import, so it will
hit this.

Fix the cause, then bound the work:

- Patch `expo-sqlite` web so `WorkerChannel` reuses one
  `SharedArrayBuffer` per worker. Make it once. Grow it only
  when a result does not fit. Use `patch-package`.
- File the bug upstream with the repro. Link it in the patch.
- Page the pull too. The server returns at most 500 changes per
  call. The client applies each page in one transaction. It moves
  the cursor after each commit and asks again until a page is short.
- Pushes already go 500 at a time, so both directions match.
- Prove with a full-vault pull into a fresh browser context.
- Count the shared buffers before and after the patch.

## Acceptance
- [ ] A fresh web build pulls the 723 changes of a full import
- [ ] The browser shows the rows after the pull
- [ ] One pull call uses one shared buffer, not one per statement
- [ ] A pull over 500 changes takes more than one page

## Outcome
The web worker reuses one `SharedArrayBuffer` per worker. The pull
pages at 500 changes, so a full import commits page by page. A fresh
web build pulled 723 changes in two pages and showed the rows.
Upstream issue: https://github.com/expo/expo/issues/55619.
