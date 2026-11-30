---
title: The app reads each note's kind from one rules table
created: 2026-11-30
priority: normal
assignee:
pr:
depends: []
---

## Spec

Waits for contracts ticket `20261130-work-kinds` and its major
release. Parent: ticket 0092. Data model: contracts ADR
`20261130-work-notes-name-their-kind`.

Today about 20 non-test files read `status`, and about 8 test it
against null to spot a deed. Replace every guess with the note's
`kind`, read through one table of rules per kind:

- `owed`: tasks and deeds yes, quests and series no.
- `ends`: tick, status, or never.
- `shows`: which surfaces list the kind.

Bump `@monkey-tasks/schemas` to the new major. Keep the screens as
they are: tasks and deeds show where they show today. Quests and
series get their rows in the planner tickets. Add a dated amendment
to ADR `20261124-a-deed-shows-on-its-day` if its rules change.

## Acceptance

- [ ] No app file outside the rules table tests `status` to find a
      deed.
- [ ] Main, the lists, Board, Today and the planner show the same
      rows as before on the seeded vault.
- [ ] A quest or series note neither crashes a screen nor lands in
      the repair block.

## Outcome
