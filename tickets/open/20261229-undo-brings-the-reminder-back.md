---
title: Undo brings the reminder back
created: 2026-12-29
priority: normal
assignee:
pr:
depends: []
---

## Spec
Delete a task that has a reminder, then tap Undo. The task comes back and
its reminder does not. The same happens when you rename a task and then
rename it back. It happens to a new task too, when it takes a renamed
task's old name and time.

Component tests with a fake phone measured all three. Nobody has checked
them on an emulator.

A delete and a rename clear the old file's reminders through
`acknowledgeTaskNow` in `stores/tasks/reminder-sync.ts`. That also records each
one as answered, in `lib/alerts/acked.ts`, for 20 minutes. Undo makes the
same file again, so the app takes its reminder for an answered one.

A reminder less than 20 minutes away never rings. By reading the code, a
later one comes back at the first read after those 20 minutes. The app has
to open in time for that.

## Acceptance
- [ ] Undo sets the task's reminder again at once
- [ ] A task renamed away and back keeps its reminder
- [ ] A new task that takes the old name and time rings
- [ ] A reminder the user answered still never rings twice
- [ ] The tests fail on main

## Outcome
(filled in before moving to done/)
