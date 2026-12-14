---
title: Deeds move into the database
created: 2026-12-14
priority: normal
assignee:
pr:
depends: [20261214-task-writes-on-the-db]
---

## Spec
Needs the operator's yes. A deed is a task with a status, but the
Journal and agent notes link to 41 deeds by name.

- Import deeds with the tasks.
- Export keeps deed names, so every link resolves.
- The deed board reads rows.
- Check `20261124-deed-vault-tidy` and `Dock/` first.

## Acceptance
- [ ] The deed board shows all 61 deeds from rows
- [ ] All 41 links still resolve in Obsidian
- [ ] The operator said yes

## Outcome
(filled in before moving to done/)
