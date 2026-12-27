---
title: An erased new line counts as gone
created: 2026-12-27
priority: low
assignee:
pr:
depends: []
---

## Spec

The review of PR #389 found three rarer ways for the Journal toast to go
too soon. Main does the same in all three.

1. Type `tea` on a new line. The write lands but reports an error, and
   the read after it fails. Another app moves the line to `22:30`. Erase
   the text and close. The toast goes, and `22:30 / tea` stays.
2. The same steps, but the other app rewords the line to `tea green`.
   The toast says `Retry saves ""`. Retry clears it, and the line stays.
3. The note holds `milk` at `8:00` and at `9:00`. Delete the second one,
   and let the write land unseen. Type `milk` back. Another app moves
   the first one to `8:30`. Retry clears the toast, and the note holds
   one `milk`.

`againstTheNote` in `app/src/lib/journal/writing.ts` compares the lines
of a block only. A new line keeps the place it may have landed in
`tried.at`. The third case counts copies per time of day, and a moved
twin looks like the typed line.

## Acceptance

- [ ] Steps 1 and 2 leave a toast that names the line. A test fails
      before the change.
- [ ] No question shows an empty name.
- [ ] Step 3 writes the second `milk`. Or an ADR amendment says why the
      app cannot tell.

## Outcome
