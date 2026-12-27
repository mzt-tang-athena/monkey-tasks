---
title: Text typed back can meet a new block at its time
created: 2026-12-27
priority: low
assignee:
pr:
depends: []
---

## Spec

Text typed back over a deletion can still go missing with no toast. The
second review of PR #389 found this case, and main does the same.

1. The note holds only `9:00 / milk`. Delete the line. The write lands
   but reports an error, and the read after it fails.
2. Another app adds a block at the same time of day, `9:00 / theirs`.
3. Type `milk` again and close. No toast shows, and the note holds no
   `milk`.

With the new block at `23:00` instead, `milk` lands. The time of day
decides it. Start at `findBlock` in `app/src/lib/journal/address.ts` and
`locate` in `app/src/lib/journal/writing.ts`, which match a line to a
block.

## Acceptance

- [ ] The steps above write `milk` or leave a toast that names it. A
      test fails before the change.
- [ ] A block another app reworded still keeps its text.

## Outcome

