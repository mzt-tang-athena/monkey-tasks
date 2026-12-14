---
title: Screens read tasks from the database
created: 2026-12-14
priority: high
assignee:
pr:
depends: [20261214-task-db-in-the-app, 20261214-task-import-and-export, 20261214-web-build-on-the-db]
---

## Spec
Cut the reads over. The web path is ready, so the e2e suite runs on the
database. Writes still go to notes until the next ticket.
This ticket ends with the database as a one-way copy.

- First launch after the update runs the import, once, with a prompt.
- The vault read for tasks and lists goes. Journal and Inbox keep it.
- `TaskItem` drops `uri`, `fileName` and `text`. Routes, press
  payloads and rows use the row id. 141 `.uri` reads need a pass.
- The cached first frame (ADR `20261126-a-cached-first-frame`) reads
  the database.
- Compare cold start before and after on the emulator.

## Acceptance
- [ ] Every screen shows the same tasks as before, per the e2e suite
- [ ] Cold-start table is in the PR
- [ ] Journal and Inbox work as before

## Outcome
(filled in before moving to done/)
