---
title: A line you leave stays on the page
created: 2026-12-27
priority: normal
assignee: work-laptop
pr: 386
depends: []
---

## Spec

Type a line, press Add and type another while an earlier save still
runs. The first line leaves the page until its turn to save comes. The
review of PR #385 held one write and typed two more lines. The page
showed `breakfast, eggs`. Before PR #385 it showed all four lines.

The page should show every line that waits, for its turn or after a
failure. A tap on such a line opens that line again, never a second copy.

The cached note must stay what the file holds. A plan on text that never
reached the file takes that text for saved, which PR #385 fixed. The page
draws the waiting lines on top of the note.

## Acceptance

- [x] With one save held, two more lines stay on the page. A test fails
      before the change.
- [x] An edit of an old block stays on the page the same way.
- [x] A tap on a waiting line opens it again, and it lands once.
- [x] A tap on another block opens that block, whatever waits above it.

## Outcome

`drawWaiting` in `app/src/lib/journal/writing.ts` draws the lines that
wait on top of the note. The hook returns them as `waiting`, and the
screen passes the drawn page to the paper. The cached note still holds
only what the file holds.

Each drawn block names what a tap opens: a waiting line, or a block of
the note. A web spec leaves a failed line, taps it and saves it once.
