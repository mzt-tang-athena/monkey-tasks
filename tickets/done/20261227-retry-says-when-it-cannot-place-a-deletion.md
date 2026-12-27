---
title: Retry says when it cannot place a deletion
created: 2026-12-27
priority: low
assignee: work-laptop
pr: 389
depends: []
---

## Spec

Retry can skip the deletion of a whole block and say nothing. The app
did the same before PR #386, and the review of that PR found it.

1. The note holds `9:00 / milk` between two other blocks. Delete the
   block, and let the save fail before it writes.
2. Another app adds a line to that block. It also adds a second block,
   `9:00 / bread`, below it.
3. Tap Retry. The toast goes, and `milk` stays in the note.

`findBlock` in `app/src/lib/journal/address.ts` cannot tell which block
to take, and returns none. `editOf` in `app/src/lib/journal/writing.ts`
then reads an empty line with no block as nothing to save. A save the
app sends again on its own drops the deletion the same way.

Both should tell the operator that the app did not delete the line. The
deletion can then wait, or the toast can say to delete the line by hand.

## Acceptance

- [x] The steps above leave a message that names the line. A test fails
      before the change.
- [x] Retry on a block that another app already deleted clears the
      toast, as now.

## Outcome

PR #389 closes this with
`20261227-the-toast-goes-only-when-the-note-agrees`, because one change
fixes both. `againstTheNote` counts the deleted lines in the note. A line
the note still holds keeps the toast. The toast says
`It still holds "milk". Delete it by hand.` A save the app sends again
on its own says the same.

The operator ends that wait by deleting the line or with Dismiss. A line
deleted in another app ends it at the next read.
