---
title: The Journal shows today's done tasks
created: 2026-11-27
priority: normal
assignee: omp
pr:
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

- [ ] A task ticked at 18:08 shows between the blocks around it.
- [ ] A date-only tick shows in "Done today".
- [ ] An untick removes the row with no daily note change.
- [ ] Emulator frames of a page with both kinds.

## Outcome

(filled in before moving to done/)
