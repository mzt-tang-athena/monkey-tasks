---
title: Repeating tasks and quests run on series notes
created: 2026-11-30
priority: low
assignee:
pr: 331
depends: [20261130-planner-evergreens]
---

## Spec

Waits for contracts ticket `20261130-repeats-move-to-series`. That
ticket decides how a series stores reminders and when a dated note
gets written.

A repeat becomes a series note with a rule and a `makes`:
`[[tasks]]` for a repeating task, `[[quests]]` for a repeating
quest. Each dated occurrence
links to it with `series`. The planner draws the coming occurrences
from the series rule. The `recurrence previous` chain retires.

- Add a dated amendment to ADR 0027.
- Read `recurrence previous` until the vault holds none.
- The phase 1 quest tick, which writes `due: D`, goes away.
- List the 11 repeating notes to migrate, and get the operator's
  yes first.

## Decision

- A series is a parent row with a rule, as repeats-on-the-db does. Close as superseded by monkey-tasks/20261214-repeats-on-the-db. (2026-12-16)

## Acceptance

- [ ] A weekly task and a weekly quest repeat from their series.
- [ ] Editing a series rule moves every coming occurrence.
- [ ] A skipped quest occurrence leaves no stale note.
- [ ] Old chained notes still read.

## Outcome

Superseded by 20261214-repeats-on-the-db. The app writes no series notes.
