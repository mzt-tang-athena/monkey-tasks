---
title: Evergreens in a planner strip, with a drop that writes a task
created: 2026-11-30
priority: normal
assignee:
pr:
depends: [20261130-planner-quests]
---

## Spec

Build the evergreen half of ADR
`20261124-optional-quests-and-evergreens`. An evergreen is
`kind: "[[series]]"` with no rule. Mockups `mock-3a` and `mock-3b`
in `docs/assets/quests/` show the strip and the drop.

- A strip under the planner's head row lists the evergreens, in
  day, week and month.
- A drag onto a day writes `<name> <date>.md`, an owed task with
  `title`, `due` and `series: "[[<evergreen>]]"`. The evergreen
  does not change. Reuse the occurrence naming from ADR 0027.
- Add from the strip makes an evergreen.
- The Kind chip gains Evergreen. A switch to it drops the date.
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

## Outcome
