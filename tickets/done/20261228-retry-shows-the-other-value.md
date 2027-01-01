---
title: Retry shows what the other device wrote
created: 2026-12-28
priority: high
assignee: work-laptop
pr: 404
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

- [x] The banner shows the other device's name or note.
- [x] `Use theirs` leaves the note alone, and no draft remains.
- [x] `Keep mine` changes the typed field alone, as Retry does today.

## Outcome

The banner shows each field that differs between the task `Keep mine`
leaves and the task `Use theirs` leaves. Each has a `Mine:` and a
`Theirs:` line. One pair of buttons answers for every field. A task that
closed meanwhile says finished or dropped, and `Keep mine` leaves it
closed.

- `lib/clash.ts` builds the question, and `clash-banner.tsx` draws it.
- `taskAfter` works out both tasks with the code that saves them.
- A button asks again when any field of the note moved since.
- The app asks nothing when both buttons would leave the same note.
- `saveTaskEdit` takes the fields that the user gave up as `taken`.
- `use-task-drafts.ts` ends the draft when the answer lands.
- `Use theirs` has no undo. The ADR says why.
- `lib/differences.ts` finds every part that differs. The banner shows
  two for each field, and one tap shows the rest.
- `Keep mine` leaves plain lines under Reference as the note has them.
- `clash-rule.test.ts` checks generated tasks: the banner shows each
  difference between what the two buttons leave.

A new status or kind no longer opens a task that closed meanwhile. The
first rule of the ADR let a new status do that.
