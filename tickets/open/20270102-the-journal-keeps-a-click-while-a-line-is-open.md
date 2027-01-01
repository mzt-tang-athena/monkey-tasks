---
title: The Journal keeps a click while a line is open
created: 2027-01-02
priority: normal
assignee:
pr:
depends: []
---

## Spec

In the web build, the first click on a done task after writing a line does
nothing.

1. Open the Journal on a day with a done task.
2. Write a line and press Return.
3. Click the done task.

The row moves 140 px on mouse down and no task opens. A browser run for
PR 430 lost the click 9 of 9 times, and its review measured the move.
Android was not tried.

The field's blur runs on mouse down and ends the session (`onBlur` in
`app/src/features/journal/journal-screen.tsx`). `JournalPaper` then drops
the field, and takes the held done log and layout again
(`app/src/features/journal/components/journal-paper.tsx`). The rows move
before mouse up.

Typed text is not at risk, going by the code: the same blur saves it. No
test holds that for this click.

## Acceptance

- [ ] One click after a written line opens the done task
- [ ] One click on a line above or below the field opens that line
- [ ] Text typed after Return is in the note after that click
- [ ] The browser test holds the mouse down for 80 ms and fails on main

## Outcome

(filled in before moving to done/)
