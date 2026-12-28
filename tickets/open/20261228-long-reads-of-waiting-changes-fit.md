---
title: Long reads of waiting changes fit
created: 2026-12-28
priority: low
assignee:
pr:
depends: [20261228-a-first-pull-of-any-size-lands-on-web]
---

## Spec

Only the web build has this. The PR 399 review found it.

One answer from the database worker can hold 64 MiB. Two reads fetch
every row in one call, so either can pass that:

- `pendingChanges` in schemas reads every unsent change.
- `rejectedChanges` in schemas reads every held back change.

Past 64 MiB the call fails with "The task database's answer is too
long". Each push then fails, and nothing unsent leaves that browser. The
sync card shows the error and no status. The changes stay in the browser.

It takes about 128 unsent notes of 512 KiB each. A pull does not meet it,
since it lands inside the worker.

Read both in pages by their ids. `pushPending` sends 500 changes at a
time already, so it needs only one batch in memory. The card needs only
the first few held back changes and a count. The reads live in the
contracts repo, so this needs a schemas release first.

## Acceptance

- [ ] 80 MiB of unsent changes go to the server from a browser
- [ ] The card opens with 80 MiB of held back changes
- [ ] The push order and the result match today's
- [ ] A phone sends the same requests as before

## Outcome

(filled in before moving to done/)
