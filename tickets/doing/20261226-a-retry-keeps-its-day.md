---
title: A Journal retry keeps its day
created: 2026-12-26
priority: normal
assignee: work-laptop
pr:
depends: []
---

## Spec

`useJournalWriting(day)` keeps its failed lines when `day` changes. A
Retry tapped after midnight then saves through the new day's write.
The old day's line lands in the new day's note.

A probe on main at c4c858a3 and on #378 at cc426207 gives the same
result. The note for 2026-12-25 holds `9:00 / breakfast`. A new line
`late` fails to write at 23:58, and the toast shows. The day turns
to 2026-12-26, and the operator taps Retry. The 2026-12-25 note keeps
only `breakfast`, and a new 2026-12-26 note gains `23:58 / late`.

A failed line belongs to the note its session opened on. A retry must
read and write that note, whatever day the page shows now. A line from
another day may also need its toast to name that day.

## Acceptance

- [ ] A retry after the day turns writes the failed line to its own
      day's note. A test runs the real hook and save on the memory
      vault.
- [ ] The new day's note gains nothing from the old day's line.
- [ ] A lost block from the old day keeps today's rules. Nothing typed
      writes nothing, and only Retry appends.
- [ ] The toast says which day a waiting line belongs to.
