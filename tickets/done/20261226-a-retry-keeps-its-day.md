---
title: A Journal retry keeps its day
created: 2026-12-26
priority: normal
assignee: work-laptop
pr: 385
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

Retry is not the only path. Closing the still-open failed line after
midnight writes `23:58 / late` into the new day's note too. The review
of #378 measured that on main at fdcc0adb and on the PR.

A failed line belongs to the day the operator typed it on. A retry must
read and write that note, whatever day the page shows now. A line from
another day may also need its toast to name that day.

## Acceptance

- [x] A retry after the day turns writes the failed line to its own
      day's note. A test runs the real hook and save on the memory
      vault.
- [x] Closing the still-open failed line after the day turns, with no
      Retry, writes it to its own day's note. The same test file
      proves it.
- [x] The new day's note gains nothing from the old day's line.
- [x] A lost block from the old day keeps today's rules. Nothing typed
      writes nothing, and only Retry appends.
- [x] The toast says which day a waiting line belongs to.

## Outcome

A Journal line now carries the day you typed it on. `EditorState` in
`app/src/lib/journal/writing.ts` holds it, and the first keystroke sets
it with the time. An old line takes the day of the page you tapped it
on. Every save of the line reads and writes that day's note.

The page shows today unless a line from another day is open. A close
that fails on a day that has passed lets the page move on. The line
waits, and the toast names its day.

Waiting lines try again as the day turns, after each save that lands
and on Retry.

Every save now goes through one queue, one write at a time. Return used
to skip it. A save that waits its turn, or whose line failed, reads its
note first.

- `use-journal-writing.queue.test.tsx` covers saves that overtake each
  other, and a write that lands and still reports an error.
- `use-journal-writing.midnight.test.tsx` runs the real hook, read and
  save on the memory vault. It covers Retry, a close, a return to the
  app and a write in flight. It also covers zones, clock changes and a
  note that is missing or deleted.
- `journal-screen.test.tsx` proves that Add after midnight keeps the
  field on the page.
- Two specs in `journal.spec.ts` drive the same rules in the browser.
- ADR `20261127-journal-tap-to-write` holds the choice and the rejected
  options, amendment 2026-12-26.

The sync model did not change. It covers one note's write, and this
change picks which note a line goes to.
