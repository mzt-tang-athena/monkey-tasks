---
title: The web build pull runs out of shared memory
created: 2026-12-16
priority: high
assignee:
pr:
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

Fix by reusing one buffer per worker, or by using the async API on
web. Prove with a full-vault pull into a fresh browser context.

## Acceptance
- [ ] A fresh web build pulls the 723 changes of a full import
- [ ] The browser shows the rows after the pull

## Outcome
(filled in before moving to done/)
