---
title: The sync card stays quick with many held back changes
created: 2026-12-28
priority: low
assignee:
pr:
depends: []
---

## Spec

The sync card in Settings draws a row with two buttons for each change
that the app held back. It also makes one database call per row for the
task's name. The app holds back a change that it cannot read, or one
that breaks a task rule. An app older than the server's schema holds
back every change in a new field. The list can then be long.

Headless Chromium on a busy laptop, 600 changes that the app held back.
The range of 3 runs. With no change held back, each pause was under
80 ms, apart from the pull on `main`.

| Longest pause | `main` | #402 |
| --- | --- | --- |
| The pull | 970-1138 ms | 278-392 ms |
| Sync now | 819-1074 ms | 270-345 ms |
| Settings after a reload | 529-1138 ms | 280-452 ms |
| Settings after a reload, processor slowed 4 times | 1955-2082 ms | 697-840 ms |

A key typed in the Token field pauses the page for up to 62 ms. With the
processor slowed 4 times, that is up to 249 ms.

Show the first few and a count, and read their names in one query. Say
how a user reaches the rest, or retries or drops them all at once.
#402 files `20261228-long-reads-of-waiting-changes-fit`, which needs the
same short read, so do the two together.

## Acceptance

- [ ] No pause over 50 ms in Settings with 600 held back changes
- [ ] The card says how many changes it holds back
- [ ] Retry and Drop still reach every one

## Outcome

(filled in before moving to done/)
