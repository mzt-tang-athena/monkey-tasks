---
title: An open sheet leaves a note that took its task's name
created: 2026-12-29
priority: high
assignee: work-laptop
pr: 412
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
- [x] The sheet closes when another note took its task's name
- [x] A tick or a drag on the old row then changes no file
- [x] The app offers the typed text, and no other task shows it
- [x] The same holds when the two changes come in two reads
- [x] An edit from another device leaves the sheet open
- [x] A first sync of 400 same-day tasks leaves it open too

## Outcome
An id stays with its note, and no other note gets it in that session. A
read decides, from the note's text before and after:

- The same text is the same note
- Another `created` value is another note
- With the same `created`, the app looks at notes new in that read
- One that keeps as many of the old lines could be the renamed task
- Then the app cannot tell, so the id goes to neither
- With no such note, the change is an edit, and the sheet stays open

`created` alone is not enough. The app writes it to the second. The
schema also takes a plain date, so two tasks can share one.

Typed text follows the same answer. The app takes the draft off the
address, and offers it as text whose task it cannot find.

Two cases remain:

- An edit elsewhere can close a short task. That takes a same-day
  task, new in that read, with as many of its lines. The text stays
- A rename the app did not see, by a note with the same `created`. If
  the renamed note changed too, the draft shows in the new one
