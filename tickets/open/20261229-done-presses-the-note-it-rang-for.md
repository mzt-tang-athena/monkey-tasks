---
title: Done presses the note it rang for
created: 2026-12-29
priority: low
assignee:
pr:
depends: []
---

## Spec
A reminder names its note by the file's address and the time it rang. Let
another app rename that note, and give the old name to a new note with the
same due time. Tap Done on the old reminder before the app reads the
vault. The press closes the new note.

The app cannot see this today, because the reminder does not say which
note it rang for. It could carry the note's `created` time and compare it
before it writes. Reminders already set do not have it, so the app must
still accept those.

## Acceptance
- [ ] Done, Didn't do and Snooze change no file when `created` differs
- [ ] The app says so, as it does for a note that moved
- [ ] A reminder that an older version set still works

## Outcome
