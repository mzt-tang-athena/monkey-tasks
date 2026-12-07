---
title: Evergreens in a planner strip, with a drop that writes a task
created: 2026-11-30
priority: normal
assignee: omp
pr: 285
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

- [x] Two drops of one evergreen write two dated tasks, and the
      evergreen stays in the strip.
- [x] Each dated task links its evergreen with `series`.
- [x] The Evergreens switch hides the strip, and it persists.
- [x] The strip fits the planner at 360pt wide.
- [x] Completing or deleting an evergreen in the editor removes it
      from the strip.
- [x] A repeating task switched to Evergreen loses its rule.
- [x] A new evergreen passes `vault-check`.

## Outcome

A series the app keeps a row for now, on a new `strip` surface that
only a series reaches. `WORK_RULES` gains it, so Main, Today and the
list tabs still never show one. `EvergreenStrip` sits under the list's
head row in Day, Week and Month, and the swipe preview draws it still.
A drop on a day, a month cell or an hour row writes
`<name> <date>.md` through `occurrenceDraft`, an owed task that carries
`title`, `due` and `series`. The evergreen note is never written, and
a second drop on one day takes the ` 2` counter.

The Kind chip gains Evergreen. `saveTaskEdit` writes `makes` and
forces `due` and `recurrence` off. The switch also drops `reminders`,
`alert weight` and `list`, since a dateless note holds none of them.
The sheet hides Due, Repeat, Alerts and the list control for the kind.
Settings gains `showEvergreens`, on by default.

ADR `20261124-optional-quests-and-evergreens` carries a dated
amendment for the two calls it left open. One is which series the
strip shows. The other is what the switch drops.

What runs next: the phone pass for the strip's TalkBack names, then
the repeats-on-series work behind contracts ticket
`20261130-repeats-move-to-series`.
