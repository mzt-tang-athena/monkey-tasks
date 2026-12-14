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
20 notes make 41 links to deeds by name. They sit in Journal,
Notes, References and Agents.

- Import deeds. The read-only copy adds them here, so no note has
  two writers.
- Export keeps deed names, so every link resolves.
- The deed board reads rows.
- Check `20261124-deed-vault-tidy` and `Dock/` first.

## Acceptance
- [ ] The deed board shows all 61 deeds from rows
- [ ] All 41 links still resolve in Obsidian
- [ ] The operator said yes

## Outcome
(filled in before moving to done/)
