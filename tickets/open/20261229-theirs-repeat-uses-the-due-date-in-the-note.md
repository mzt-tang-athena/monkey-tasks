---
title: The banner words the other device's repeat with its own due date
created: 2026-12-29
priority: low
assignee:
pr:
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

- [ ] The `Theirs:` line uses the due date now in the note.
- [ ] A test changes both fields on the other device and only the repeat
      here.

## Outcome

(filled in before moving to done/)
