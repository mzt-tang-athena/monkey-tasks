---
title: Retry shows what the other device wrote
created: 2026-12-28
priority: high
assignee:
pr:
depends: [20261228-a-task-edit-survives-a-new-activity]
---

## Spec

Another device can change a name or a note while a draft of it waits. The
first save then refuses, and the banner says "The note changed on disk.
Retry writes this change onto it." It does not say what the other device
wrote. The user cannot tell what Retry overwrites.

The recommendation is to show the other value and to let the user pick:

- The banner names the field and quotes the value now in the note.
- `Keep mine` writes the draft, as Retry does today.
- `Use theirs` puts the note's value in the field and ends the draft.
- A failure that is no conflict keeps the plain Retry.

`Use theirs` ends the draft through `use-task-drafts.ts`, its one owner.

Retry also erases a change to another field. Main does this too. Retry
writes every field the sheet holds, not only the typed one. A probe on
the memory vault showed it:

1. Open a task with no due date.
2. Another device gives it a due date.
3. Type a new name. The save refuses, and the banner offers Retry.
4. Tap Retry. The name lands, and the due date goes.

Retry must write only the fields the user changed.

## Acceptance

- [ ] The banner shows the other device's name or note.
- [ ] `Use theirs` leaves the note alone, and no draft remains.
- [ ] `Keep mine` changes the typed field alone, and a test holds the
  due date case.

## Outcome
