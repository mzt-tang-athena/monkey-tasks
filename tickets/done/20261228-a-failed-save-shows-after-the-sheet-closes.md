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

One queue holds every failed save: a task, a new task or note, an Inbox
note and a Journal line. `src/lib/unsaved/queue.ts` has its rules as plain
functions. `UnsavedProvider` shows the last one to fail and counts the rest.
An entry leaves when its text lands or when the user ends it.

An entry is the write that failed, apart from what the user types next. The message comes back after a restart, on whichever page opens.
`unsaved-messages.test.tsx` covers each pair of failures in both orders,
across a sheet, a tab, a new read and a restart.

One gap stays. A failed date or list has no draft file. It goes when
Android kills the app before the user taps Open.
