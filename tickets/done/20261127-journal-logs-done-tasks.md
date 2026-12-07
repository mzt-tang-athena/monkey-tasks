---
title: The Journal shows today's done tasks
created: 2026-11-27
priority: normal
assignee: omp
pr: 286
depends: [20261127-journal-writes-on-the-page]
---

## Spec

Build the done log in ADR `20261127-journal-tap-to-write`. The page
reads today's ticked tasks live. It writes nothing to the daily note.

- A `completed` with a time sits in the timeline at that time.
- A done row shows muted, with a check, and takes no edit.
- A `completed` with only a date sits in a "Done today" group under
  the day's title.
- A tap on a done row opens the task editor.
- An untick removes the row.

Every tick writes `completed` with a time, recurring ones too. A
recurring task's note name can carry another day, as in
`Medication taken 2026-11-28.md`. Place each row by its `completed`
time, never by the name.

Decide how the page reads ticked tasks: through the task store or a
query of its own. Record the pick in the ADR as a dated amendment.

Update README's Journal section: the journal now reads task notes.

## Acceptance

- [x] A task ticked at 18:08 shows between the blocks around it.
- [x] A date-only tick shows in "Done today".
- [x] An untick removes the row with no daily note change.
- [x] Emulator frames of a page with both kinds.

## Outcome

Shipped in #286. The Journal page logs today's ticks. A tick with a time
sits in the timeline at that time. A tick with a date alone sits in
"Done today" under the day's title. A row reads muted, with a check. A
tap opens the task editor, and an untick removes it. The daily note
never holds a copy.

The page reads the task store, so an untick clears the row in the same
frame. ADR `20261127-journal-tap-to-write` records that pick as its
2026-12-07 amendment. Rows sit by `completed`, never by the note name. A
task and a quest count. A deed ends with a status, so the Board owns it.
A done deed does carry `completed`. This ticket's note got that wrong.
The log still leaves a deed out, because the Board shows it.

Proof: `done.test.ts` and `journal-paper.test.tsx` hold the rules.
`journal.spec.ts` holds the page in both motion modes.
`journeys/android-journal-done.sh` holds the device. Evidence in
`~/code/monkey-tasks/worktrees/evidence-journal-done/`.

Next: none.
