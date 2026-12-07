---
title: The app reads each note's kind from one rules table
created: 2026-11-30
priority: normal
assignee: omp
pr: 275
depends: []
---

## Spec

Waits for contracts ticket `20261130-work-kinds` and its major
release. Parent: ticket 0092. Data model: contracts ADR
`20261130-work-notes-name-their-kind`.

Today about 13 non-test files read a note's `status`, and about 7
use it to spot a deed. Replace every guess with the note's
`kind`, read through one table of rules per kind:

- `owed`: tasks and deeds yes, quests and series no.
- `ends`: tick, status, or never.
- `shows`: which surfaces list the kind.

Bump `@monkey-tasks/schemas` to the new major. Keep the screens as
they are: tasks and deeds show where they show today. Quests and
series get their rows in the planner tickets. Add a dated amendment
to ADR `20261124-a-deed-shows-on-its-day` if its rules change.

## Acceptance

- [x] No app file outside the rules table tests `status` to find a
      deed.
- [x] Main, the lists, Board, Today and the planner show the same
      rows as before on the seeded vault.
- [x] A quest or series note neither crashes a screen nor lands in
      the repair block.

## Outcome

The app reads every work note with `workFrontmatter` and one row in
`app/src/lib/work-rules.ts` decides what to do with its kind. Tasks
and deeds keep their rows. A valid quest or series parses, and the read
drops it before it becomes a row. A work note that fails its schema
keeps a repair row. A deed keeps `kind: "[[deeds]]"` on write.
One the 1.4 app rewrote to the task kind reads as a deed, and heals
on its next write.
The emulator before/after frames and the web suite are in the PR.
