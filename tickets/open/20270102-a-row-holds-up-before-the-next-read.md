---
title: A row holds up before the next read
created: 2027-01-02
priority: normal
assignee:
pr:
depends: []
---

## Spec

Three things go wrong in the short time before the app reads the vault.

**Delete right after Undo.** Delete a task, tap Undo, open it and delete
it again before the file exists. The app says `The task could not be
deleted.` The row can stay until the next read. `useRestoreTask` shows the
row under a `pending://` address, and `useDeleteTask` removes that address.

**A reminder tapped with the app closed.** For a task the saved rows do
not hold, the screen says `That note is no longer here.` until the first
read lands. `task-editor-screen.tsx` checks only for `loading`, and the
store says `ready` while it shows saved rows. For a saved row, the route
opens the sheet before the read, although the lists keep those rows
untappable.

**Two rows with one id.** Rename `X` to `Y` in the app. Another device
makes a new `X`, and the app reads it. Then rename `Y` back to `X` before
the next read. Both rows get the id `X.md#2`. A test of `carryIds` in
`app/src/stores/tasks/rows.ts` gave this. The next read leaves one row.

The first two come from reading the code, and from the review of PR 411.

## Acceptance

- [ ] Delete right after Undo removes the file
- [ ] A tapped reminder waits for the first read before it says gone
- [ ] A reminder opens no sheet over a row from before the read
- [ ] No two rows share an id after the renames above
- [ ] The tests fail on main

## Outcome

(filled in before moving to done/)
