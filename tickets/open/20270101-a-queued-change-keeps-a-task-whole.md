---
title: A queued change keeps a task whole
created: 2027-01-01
priority: high
assignee:
pr:
depends: []
---

## Spec
A save can write a deed with no status, or a quest with no date. The app
asks nothing. Both need another device's change to land under a save, and
a second change here before that save ends.

- You save a deed's alarm, and the other device clears its date. You
  then make it a quest. The note stays a deed and loses its status.
- You save a deed's alarm, and the other device makes it a quest. You
  then clear the date. The note is a quest with no date.

The second save starts from the note as the first one left it, so no
field clashes. `fieldsToSave` in `save-task-edit.ts` then drops the new
kind for want of a date, and still writes the empty status. For the
quest, it writes the empty date.

The app cannot read such a note as a task. It leaves the planner and the
list sections, and shows only in the repair block on Lists. A test on the
memory vault gave both notes on 2027-01-02.

## Acceptance
- [ ] No save leaves a deed without a status
- [ ] No save leaves a quest without a date
- [ ] The app says so when it cannot take the kind or the cleared date
- [ ] Both tests fail on main

## Outcome
(filled in before moving to done/)
