---
title: Retry shows what the other device wrote
created: 2026-12-28
priority: high
assignee: work-laptop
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

`FieldsChangedError` already carries the other value in `found`. The
session keeps it for Retry, so the banner can read it from there. Retry
replaces the clashing field alone, which #397 fixed.

This changes how the app looks, so the operator decides on it.

**The operator approved this design on 2026-12-28.** The banner names the
field and quotes the value now in the note. `Keep mine` writes the draft.
`Use theirs` takes the note's value and ends the draft.

## Acceptance

- [ ] The banner shows the other device's name or note.
- [ ] `Use theirs` leaves the note alone, and no draft remains.
- [ ] `Keep mine` changes the typed field alone, as Retry does today.

## Outcome
