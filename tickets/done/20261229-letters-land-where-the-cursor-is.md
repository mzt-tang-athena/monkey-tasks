---
title: Letters land where the cursor is in a task note
created: 2026-12-29
priority: high
assignee: work-laptop
pr: 409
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
- [x] Text typed at the start or in the middle lands in typed order
- [x] A replaced selection, a delete, a paste and a new line land right
- [x] A keyboard suggestion and an emoji land right
- [x] The draft on disk holds the text the field shows
- [x] The Outcome names every text field that had the cause
- [x] A component test and an emulator journey fail on main

## Outcome
A sheet draws its content one commit after the state change. After each
key, React Native's field first saw the old text and wrote it back to the
phone. The new text followed, and Android moved the cursor one place back.

`components/ui/text-input.tsx` shows the typed text for that one commit,
then its owner's text again. ADR `20261229-one-text-input-for-the-app` has
the reasons.

Fields that had the cause, all fixed:

- Task name and task note
- New task
- New Inbox note, and its title
- New evergreen
- Reference search
- Command search

Fields that never had it:

- List search and the repeat rule, which keep their text inside the sheet
- Inbox note page, Inbox search and the sync settings, outside any sheet
- Journal line, outside any sheet, and it places its own cursor

Every release since v1.0.0 has the fault. We measured v1.5.1 and inferred
the older ones from the code. The app saved and synced such text in the
wrong order. An emoji put inside a text cut off everything after it. The app
cannot tell such text from other text, so it repairs none.
