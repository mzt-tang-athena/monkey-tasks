---
title: A message shows the words just typed
created: 2027-01-03
priority: low
assignee:
pr:
depends: [20270102-a-start-from-a-reminder-shows-unsaved-text]
---

## Spec

The message for a task's hidden note shows the first two lines of the
whole note. Text typed at the end of a long note is out of view. The
message then shows only words from an earlier save. The user cannot tell
what is at stake.

`unsavedTasks` in `app/src/features/task-editor/lib/unsaved-tasks.ts`
passes the full text as `neverSent`, and `Toast` cuts it at two lines.
The draft also holds `base`, the note's text when the edit began. The
first line that `base` does not hold is the one to show.

## Acceptance

- [ ] After a line at the end of a long note, the message shows that line
- [ ] A change inside a line shows the line as it reads now
- [ ] A draft that only deletes text still has a message with words in it
- [ ] A task's name reads as it does today

## Outcome

(filled in before moving to done/)
