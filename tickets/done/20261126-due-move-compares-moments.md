---
title: A due move compares moments, not strings
created: 2026-11-26
priority: low
assignee: work-laptop
pr: 339
depends: []
---

## Spec

Since PR #261, `reconcileTask` in `reminder-sync.ts` dismisses a
task's tray reminder when its due moves. It compares the raw `due`
strings. Today every write keeps the string as written, so a
string-only change can't happen.

A future path that rewrites the string without moving the moment
would dismiss a live reminder. An example is one that trims the
seconds, which `parseStoredDate` accepts and ignores.

- Compare the parsed moments, not the strings.
- Keep a due cleared to none as a move.

## Acceptance

- [x] A rewrite of the same moment keeps the tray reminder.
- [x] A real move still dismisses it, tested.

## Outcome

`reconcileTask` now compares each due through `dueMoment`. It
parses the due and writes it back in one form. A string change that
keeps the minute is no move.

| Due change | Tray ring |
| --- | --- |
| Seconds added or trimmed | kept |
| Moved to another time | dismissed |
| Timed turns all-day | dismissed |
| Cleared to none | dismissed |
| Becomes unreadable | dismissed |

A switch between all-day and timed counts as a move. It changes
whether the due rings and which buttons the ring offers.

A new test for a seconds-only rewrite fails on the old string
compare. It passes with the fix.
