---
title: A field that opens with the keyboard takes every letter
created: 2026-12-29
priority: high
assignee: work-laptop
pr: 416
depends: []
---

## Spec
On Android, a field that opens with the keyboard up sometimes ignores
all typing. The keyboard shows and its keys press, but the field stays
empty. A tap on the field does not help. Reopening it often does.

Measured on the emulator, 60 turns a field and build:

| Field | v1.5.1 | dcab29d3 |
| --- | --- | --- |
| Find a reference | 4 lost | 6 lost |
| New task | 0 lost | 0 lost |
| New Inbox note | 0 lost | 0 lost |

A task's own note lost its text in 1 of its first 20 turns on dcab29d3.
A stock Android field lost none.

Find the step that leaves the keyboard's connection dead. Prove it by
switching it on and off. Fix it in one shared place, with no timer,
delay, retry or refocus.

## Acceptance
- [x] A forced check loses the letters on main, every time
- [x] The same check passes with the fix, for every field that focuses itself
- [x] A stock Android field passes the same check, before and after
- [x] The Outcome names the cause and every field that had it

Changelog line, to add after 1.5.3 is out:

- Android fields that open with the keyboard take every letter.

## Outcome

React Native writes a field's empty text over its empty text just after
the field asks for the keyboard. Android then starts a second session. A
keyboard that hears of the second before the first stays on the first,
and the field refuses its keys. The Journal line sends the same write
again when it places its cursor.

Every field that focuses itself had it:

- Find a reference, from a task and from a new task
- A task's list and a task's note
- New task, new Inbox note and new evergreen
- The command search
- The Journal line

`useSelfFocus` now asks for the keyboard after that write, on the field's
first `onContentSizeChange`. The shared `TextInput` and the Journal line
use it, and ESLint refuses a raw `autoFocus` there. The ADR
`20261229-a-field-focuses-itself-once-its-text-is-in` has the reasons,
the ways we tried, and when to delete the hook.

`journeys/android-first-letters.sh` forces the fault with a keyboard that
starts one second late. It also fails when Android restarts the keyboard
or the keyboard stays hidden.
