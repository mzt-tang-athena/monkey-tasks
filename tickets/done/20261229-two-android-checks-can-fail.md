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

The phone works out tomorrow, from seconds. The first version of this
fix asked the computer. The `date` on a Mac gave nothing, so any date
passed again. The journey now stops when either answer from the phone is
not whole.

The tick journey restarts the app, so the Completed group starts folded.
It opens the group once. On a good build the old journey failed and the
new one passes. It fails on a build where a ticked row stays in its open
group. It also fails when the screen gives no place for the row.

Neither journey runs near midnight on the phone. A quest leaves Today
when its day ends. The next Supplements shows on its own day. That made a
good app fail. An earlier version waited up to 15 minutes for the new
day. The idle watcher stops an unused emulator after 5.

- `phone_to_midday` in `android-env.sh` moves the phone to a zone whose
  time is between 12:00 and 13:00. It runs before the app starts.
- The phone goes back to Pacific/Auckland when the journey ends. A
  failure or an interrupt does that too.
- It needs no root. It turns off automatic zone detection, because the
  phone's network put the old zone back in a test.
- A running app keeps the zone it started with. Each journey restarts
  the app after the change.

No Android script gives the phone's `date` a word. Five others still ask
the computer for a date. Ticket
`20261230-the-journeys-ask-the-phone-for-every-date` has them.
