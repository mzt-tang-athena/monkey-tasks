---
title: Letters land where the cursor is in a task note
created: 2026-12-29
priority: high
assignee: work-laptop
pr:
depends: []
---

## Spec
On Android, open a task that has a note and tap "Edit note". Tap at the
start or in the middle of the text, and type. The letters come out in
reverse: "would" lands as "dluow". Typing at the end, or in an empty
note, is fine. The Inbox note page and the Journal line are fine.

Find the first wrong step, and fix it there. Check every other text
field for the same cause. Add no timer, delay or cursor restore.

## Acceptance
- [ ] Text typed at the start or in the middle lands in typed order
- [ ] A replaced selection, a delete, a paste and a new line land right
- [ ] A keyboard suggestion and an emoji land right
- [ ] The draft on disk holds the text the field shows
- [ ] The Outcome names every text field that had the cause
- [ ] A component test and an emulator journey fail on main

## Outcome
