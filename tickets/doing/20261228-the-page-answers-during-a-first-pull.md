---
title: The page answers during a first pull
created: 2026-12-28
priority: high
assignee: work-laptop
pr:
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

- [ ] No pause over 50 ms in a first pull of 5000 tasks
- [ ] A web spec types in the page while a pull lands
- [ ] A pull cut off halfway goes on from the last whole page
- [ ] The rows, stamps and clock match a pull on the phone
- [ ] Android does the same work, and no slower

## Outcome

(filled in before moving to done/)
