---
title: A drag writes only its own note
created: 2027-01-02
priority: high
assignee:
pr:
depends: [20261229-an-open-sheet-leaves-a-note-that-took-the-name]
---

## Spec

A drag can write to a note the user never touched. Another device renames
a task and gives the old file name to a new note. Before the app reads the
vault, you drag the old row. The drag writes into the new note.

1. The list shows task `Call`, from `Call.md`.
2. Elsewhere, `Call.md` gets a new name and another note takes `Call.md`.
3. Drag `Call` to a day in Planner, between Board columns, or to reorder.
4. The new note gets the date, the status or the order.

A test on the memory vault did this through `patchTaskNote`. The other
note took the new `due` and `order`.

`patchTaskNote` in `app/src/stores/tasks/task-actions.ts` reads whatever
file sits at the row's address and patches it. `usePatchTask` and
`useReorderSection` both write through it, and neither checks which note
it read.

PR 412 adds `onlyThisNote` for the sheet's writes and says that drags
need their own ticket. Use the same check here.

## Acceptance

- [ ] A drag on a row changes no file when another note took its name
- [ ] This holds for a day, a Board column and a reorder
- [ ] A reorder that meets such a note changes no `order`
- [ ] The app says that the change is not saved
- [ ] An edit from another device does not refuse a drag
- [ ] The tests fail on main

## Outcome

(filled in before moving to done/)
