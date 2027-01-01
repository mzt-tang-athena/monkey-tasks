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

A delete and a new note with the old name does the same. A save, a tick
or a delete before the next read also reaches the new note.

## Acceptance
- [x] The sheet closes when another note took its task's name
- [x] A save, a tick or a delete from the sheet changes no other note
- [x] That holds before the next read, and while a save runs
- [x] A tick or a drag on the old row changes no file after the read
- [x] The app offers the typed text, and no other task shows it
- [x] The app says that an unsaved date or list is not saved
- [x] The same holds when the two changes come in two reads
- [x] The same holds after a restart, and while both values show
- [x] An edit from another device leaves the sheet open
- [x] A first sync of 400 same-day tasks leaves it open too

## Outcome
An id stays with its note, and no other note gets it in that session. A
save, a tick and a delete check the note again at each read of the file.
`isSameNote` decides for both:

- The same text is the same note
- Another `created` value is another note
- A new file that keeps as many of the old lines could be the old task
- Then the app cannot tell, so the answer is no
- With only a day or a minute in `created`, one old line must remain
- A task with one line of its own counts as edited, not replaced

Typed text follows the same answer. The app takes the draft off the
address, and offers it as text whose task it cannot find. ADR
`20261210-how-the-app-writes-the-vault` has the rule and its reasons.

Three cases remain:

- An edit elsewhere can close a sheet when `created` names no second. It
  must change every line, or come with a new file that shares as many.
  The text stays
- A task deleted elsewhere and a new one with its name and its day can
  read as one edited note. They share a line, or the old one has one
- The app overwrites a note that lands between the last read and the
  write, because SAF has no checked write
