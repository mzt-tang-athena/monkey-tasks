---
title: An open sheet leaves a note that took its task's name
created: 2026-12-29
priority: high
assignee:
pr:
depends: [20261229-a-reminder-opens-its-task]
---

## Spec
Open a task on the phone. On another device, rename its file and give the
old name to a new note. When one read brings both, the sheet stays open
over the new note. A tick, a drag or a delete then reaches that note.
Text you typed for the first task shows in it too.

An id and a draft go by the file's address, so they pass to the note that
took it. Keep an id or a draft only with the note it came from. When the app cannot tell, close the sheet and offer the text.

## Acceptance
- [ ] The sheet closes when another note took its task's name
- [ ] A tick or a drag on the old row then changes no file
- [ ] The app offers the typed text, and no other task shows it
- [ ] The same holds when the two changes come in two reads
- [ ] An edit from another device leaves the sheet open

## Outcome
