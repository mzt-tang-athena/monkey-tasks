---
title: A tap or a tick reaches its own task
created: 2026-12-29
priority: high
assignee: work-laptop
pr: 411
depends: []
---

## Spec
Add a task in the app, due in two minutes, and leave the app. Tap its
reminder. The app says "That note is no longer here." This happens with
the app still running and after Android closed it. A task that was in the
vault at the start opens fine.

The same cause can tick the wrong task. After a restart, a task made in
the app can share its id with one made before the restart. A tick on one
then closes the other.

Find the first wrong step for each, and fix it there. Add no retry and no
wait. Keep to the plan in ADR `20261214-tasks-live-in-sqlite`.

## Acceptance
- [ ] No two rows share an id (one mix does, see
  `20270102-a-row-holds-up-before-the-next-read`)
- [x] After changes made in the app, each write reaches its own file
- [x] A reminder opens its task, warm or killed, made here or not
- [x] A reminder opens its task after a rename
- [x] A saved row list from v1.5.1 with shared ids starts clean
- [x] A reminder that an older version set still opens its task
- [x] An open sheet keeps its task after a rename in the app
- [x] An emulator journey covers both faults, and fails on main

## Outcome
Two faults, both about how the app names a task inside itself.

**The wrong task.** The app saves the first tab's rows, so the next start
shows them at once. It saved each row's id too. A task made in the app
has a counted id, `pending://1`, and the count starts again in each
session. After a restart, a new task could get the id of a saved one. A
tick, delete or drag on the old task then reached the new one. That
lasted until the app read the vault again. The app refused an edit,
because the text on disk differed.

A saved row now takes its file's address as its id. The app drops a list
that an older version saved. Such a list can hold one task's text at
another task's file. A task that Undo brings back starts like a new task.
Another row can hold its old id or address by then.

The count now starts from the clock, as draft ids do. A name typed into a
task whose file did not exist yet kept the counted address. After a
restart, it showed in the next new task.

**The reminder.** A reminder carries its file's address. The task route
compared that with the row's id. The two differ for a task made or renamed
in the app. The saved ids carried the fault across a restart. The route
now looks for the file first.

A rule test plays random mixes of changes, reads and restarts. After each
step, only the file it aimed at may differ.

What else holds an id, and what happens now:

- Done, Didn't do and Snooze use the file's address, so they were right
- Drafts, kept presses and failed presses use the address too
- The sheet, the lists, the planner and drags use the id, now unique
- Pick a day on the snooze sheet had the reminder's fault, now fixed

Left as they were:

- An open sheet closes when another app renames its file, as before.
  The app keeps the typed text and offers it. Filed as
  `20261229-an-open-sheet-follows-an-outside-rename`
- An open sheet can still move to another task. That takes another app
  that renames the file and gives its name to a new note in one read.
  `20261229-an-open-sheet-leaves-a-note-that-took-the-name` fixes it
- Done can close such a new note, when it has the same due time. Filed
  as `20261229-done-presses-the-note-it-rang-for`
- A reminder fails when another app renamed its file while closed
- Retry on a failed Done fails after a rename, and says so
- Undo loses the reminder: `20261229-undo-brings-the-reminder-back`

Reading the code of each release dates the parts. Reminders fail from
v1.0.0, and after a restart from v1.4.0. The shared id after a restart
dates from v1.4.0, and the one after Undo from v1.0.0.
