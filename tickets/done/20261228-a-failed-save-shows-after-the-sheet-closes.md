---
title: A failed save shows after the task sheet closes
created: 2026-12-28
priority: normal
assignee: work-laptop
pr: 408
depends: [20261228-a-task-edit-survives-a-new-activity]
---

## Spec

Closing the task sheet saves the name. When that save fails, the sheet
has gone, and nothing on screen says so. The list still shows the old
name. The text waits in its draft file, and the next start opens the
sheet again. Until then the user believes the save worked.

Tell the user at once, with a way back to the text. A failed due date or
list has the same gap, and no draft file holds it.

## Acceptance

- [x] A save that fails after the sheet closes shows on screen.
- [x] One tap opens the task with the text and Retry.
- [x] A failed due date and a failed list show too.

## Outcome

A failed save already waits in the editor's state. `UnsavedTasks` reads it
and shows a toast that names the task. Open brings the sheet back with the
change and Retry. Discard ends the change and its draft.

The toast has no timer. It goes when the change lands or when the note
comes to hold it. `unsaved-tasks.test.tsx` covers each field and two
failures in a row. It also covers a toast already up, the background and a
later success.

One gap stays. A failed date or list has no draft file. It goes when
Android kills the app before the user taps Open.
