---
title: Two Android checks fail when the app is wrong, and only then
created: 2026-12-29
priority: normal
assignee: work-laptop
pr:
depends: []
---

## Spec

Two of the emulator journeys give the wrong answer.

- `android-press-under-the-sheet.sh` checks that Retry saves the new date.
  It asks the phone for `date -d tomorrow`. Android's `date` does not know
  that word and prints nothing. The check then looks for `due: ` with no
  date, so any date passes. That hid a second fault. The date picker is
  still open, so the tap on Retry lands on the picker and saves nothing.
- `android-today-tick.sh` ticks two tasks in turn and opens the Completed
  group each time. After the first task the group is already open, so the
  second tap closes it. The journey then fails on a good app.

## Acceptance

- [ ] The press journey presses Retry and passes on a good build
- [ ] The press journey fails on a build where Retry drops the new date
- [ ] The tick journey passes on a good build
- [ ] The tick journey fails on a build where an unticked row stays stuck
- [ ] No other Android script gives the phone a date in words

## Outcome
