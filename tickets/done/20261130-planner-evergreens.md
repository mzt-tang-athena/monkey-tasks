---
title: Evergreens in a planner strip, with a drop that writes a task
created: 2026-11-30
priority: normal
assignee: omp
pr:
depends: [20261130-planner-quests]
---

## Spec

Build the evergreen half of ADR
`20261124-optional-quests-and-evergreens`. An evergreen is
`kind: "[[series]]"` with `makes: "[[tasks]]"` and no rule.
Mockups `mock-3a` and `mock-3b` in `docs/assets/quests/` show the
strip and the drop.

- A strip under the planner's head row lists the evergreens, in
  day, week and month. A tap on one opens it in the task editor.
- A drag onto a day writes `<name> <date>.md`, an owed task with
  `title`, `due` and `series: "[[<evergreen>]]"`. The evergreen
  does not change. Reuse the occurrence naming from ADR 0027.
- Add from the strip makes an evergreen, with `makes: "[[tasks]]"`.
- The Kind chip gains Evergreen. A switch to it writes
  `kind: "[[series]]"` and `makes: "[[tasks]]"`, and drops the date
  and any repeat rule.
- Completing or deleting the evergreen in the editor retires it.
- Settings: an Evergreens switch beside Quests, on by default,
  kept as `showEvergreens`.
- Evergreens stay off Main, the list tabs and Today.

## Acceptance

- [ ] Two drops of one evergreen write two dated tasks, and the
      evergreen stays in the strip.
- [ ] Each dated task links its evergreen with `series`.
- [ ] The Evergreens switch hides the strip, and it persists.
- [ ] The strip fits the planner at 360pt wide.
- [ ] Completing or deleting an evergreen in the editor removes it
      from the strip.
- [ ] A repeating task switched to Evergreen loses its rule.
- [ ] A new evergreen passes `vault-check`.

## Outcome
