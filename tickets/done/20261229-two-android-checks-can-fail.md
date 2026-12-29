---
title: Two Android checks fail when the app is wrong, and only then
created: 2026-12-29
priority: normal
assignee: work-laptop
pr: 413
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

- [x] The press journey presses Retry and passes on a good build
- [x] The press journey fails on a build where Retry drops the new date
- [x] The tick journey passes on a good build
- [x] The tick journey fails on a build where a ticked row stays in its open group
- [x] No other Android script gives the phone a date in words

## Outcome
The press journey closes the date picker, presses Retry and looks for
tomorrow's date. On a build where Retry drops the date, the old journey
passed and the new one fails. On a good build the app writes the date.

The tick journey taps the Completed header only when the task is not
under it. On a good build the old journey failed and the new one passes.
It fails on a build where a ticked row stays in its open group.

The other scripts give Android's `date` seconds, or run `date` on the
computer.
