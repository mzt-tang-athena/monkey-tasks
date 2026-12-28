---
title: The banner words the other device's repeat with its own due date
created: 2026-12-29
priority: low
assignee: work-laptop
pr: 404
depends: [20261228-retry-shows-the-other-value]
---

## Spec

The words for a repeat depend on the due date, such as "Every month on
the 2nd". The banner's `Theirs:` line uses the due date from when the
sheet opened. The other device can change the due date and the repeat.
When the user changed only the repeat, the line can name the wrong day.
The repeat that `Use theirs` leaves in the note is right.

`FieldsChangedError.found` holds only the fields that clash. The banner
does not know the new due date.

## Acceptance

- [x] The `Theirs:` line uses the due date now in the note.
- [x] A test changes both fields on the other device and only the repeat
      here.

## Outcome

Each line now takes its words from the whole task that its button
leaves. `Theirs:` names the day of the date in the note. `Mine:` had the
same fault, and names the day of the date that it saves.
`FieldsChangedError` carries the note, so the banner knows both.
