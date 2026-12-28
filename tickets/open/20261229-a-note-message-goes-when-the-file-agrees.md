---
title: A note's message goes when the file holds its text
created: 2026-12-29
priority: low
assignee:
pr:
depends: [20261228-a-failed-save-shows-after-the-sheet-closes]
---

## Spec

An Inbox note fails to save on the phone. Another device then writes the
same text to that note. The message on the phone still says that the note
did not save. It goes only when the user opens the note.

Compare the failed text with the note on each read of the folder. End the
failure when they match.

## Acceptance

- [ ] The message goes once a read finds the same text in the file.
- [ ] A note with other text keeps its message and its Retry.

## Outcome
