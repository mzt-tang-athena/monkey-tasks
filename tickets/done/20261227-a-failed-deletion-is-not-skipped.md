---
title: A failed deletion is not skipped
created: 2026-12-27
priority: normal
assignee: work-laptop
pr: 386
depends: []
---

## Spec

`locateTried` in `app/src/lib/journal/writing.ts` can take another app's
block for the one a failed save wrote. The review of PR #385 found it.

1. The note holds `9:00 / breakfast, eggs`. Delete `eggs`, and let the
   save fail before it writes.
2. Another app adds a second block, `9:00 / breakfast`.
3. Tap Retry. The app keeps `eggs` and clears the toast.

Before PR #385 the app removed `eggs`. That is the right result: the
operator deleted the line, and the note still holds the old block.

A save that failed did not land while the note still holds the old block
byte for byte. The app should also read the note right after a failed
save. It then knows at once whether that save landed, before another app
can blur the answer.

## Acceptance

- [x] The steps above remove `eggs` and leave the other app's block
      alone. A test fails before the change.
- [x] An edit that landed and then reported an error writes nothing
      twice. That holds when another app changes its block next.

## Outcome

`locateEdit` in `app/src/lib/journal/writing.ts` looks for the old block
first. While the note holds it byte for byte, the save did not land, so
Retry applies the deletion. Main at 98932fa5 fails the new test.

The hook reads the note right after a failed save and keeps the answer
on the session, as `readBack`. Another app can then change the block
without a second copy of the line.

One case stays open, as on main. Another app changes the block and adds
a second one before Retry. The app cannot tell which block to edit. It
clears the toast, and the line stays in the note. Ticket
`20261227-retry-says-when-it-cannot-place-a-deletion` holds that work.
