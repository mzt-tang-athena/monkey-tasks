---
title: An untick keeps a next note you added to
created: 2026-12-28
priority: high
assignee: work-laptop
pr: 406
depends: []
---

## Spec

The PR 403 review found this on `main`. Tick a repeating task, add a line
to the properties of its next note, then untick the task. The app deletes
the next note and says nothing. It happens with a property of your own, a
comment, an indented line, a dash line or a second title.

A second case loses a note nobody touched. Two tasks named `Call` in two
folders repeat on the same day. Unticking one can delete the next note of
the other.

Ticket `20261224-untick-keeps-an-edited-next-row` is about the database.
There a row's stamps say if anyone wrote to it, and its id says which task
made it. That ticket covers an edit on another device, not these two cases.

## Acceptance

- [x] Each of the five edits keeps the note, and the app says why
- [x] An untick never deletes a next note in another folder
- [x] A note that another app only reformats still goes
- [x] Tick, untick that keeps the note, then tick leaves one next note
- [x] Each case has a test, and the lost notes fail on `main`

## Outcome

The untick compared only the values it knows. Now the note must also have
the lines that a tick writes, and no others. A place in the list does not
count. Quotes, indents, blank lines, line endings and property order do not
count either.

The untick now takes a next note only from the task's own folder. If the
note moved, both notes stay and the app says so.

An untick now also keeps a note from an older app with the line
`alert weight: quiet`. Apps from 16 to 26 November 2026 wrote it.
