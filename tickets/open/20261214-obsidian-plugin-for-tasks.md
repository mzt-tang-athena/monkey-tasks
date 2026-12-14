---
title: An Obsidian plugin for tasks and deeds
created: 2026-12-14
priority: normal
assignee:
pr:
depends: [20261214-web-build-on-the-db, 20261214-deeds-into-the-db]
---

## Spec
ADR `20261214-tasks-live-in-sqlite`, amendment of 2026-12-14. The
operator wants desktop editing in Obsidian too, after the web build.

- The plugin is a sync client of the athena server. It reuses the
  contracts sync core.
- It shows and edits tasks, lists and deeds inside Obsidian.
- A note can name a task or deed with a short reference. The plugin
  finds the row and shows it in place. Design the syntax here. It
  need not use `@`.
- Decide what happens to the read-only copy once the plugin ships.

## Acceptance
- [ ] An edit in the plugin reaches the phone after one sync
- [ ] A reference in a note shows the live task or deed
- [ ] An ADR records the reference syntax

## Outcome
(filled in before moving to done/)
