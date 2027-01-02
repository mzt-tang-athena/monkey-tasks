---
title: A start from a reminder shows the unsaved text
created: 2027-01-02
priority: high
assignee:
pr:
depends: []
---

## Spec

Text typed into a task and not saved can hide after a restart. The phone
holds it, and no screen shows it.

1. Give a task a reminder a few minutes ahead.
2. Type in the note of another task. Do not save.
3. Kill the app, and tap the reminder.

The reminder's task opens. Nothing says that text waits. Only opening
the other task shows it, and Settings, Sync says `Nothing waiting`. An
uninstall then deletes the text.

`start` in `app/src/lib/drafts/use-start.ts` calls `putDraftsAway`
(`returning.ts`) on a start from a reminder. It marks every draft
closed. A task draft with no failed save shows only when its task opens.

A normal start has a smaller window. `startReturn` marks the draft
closed before its sheet is up. A kill at that point hides it too.

The review of PR 426 read this in the code, and its journey showed it on
an emulator. Keep ticket `20270101-a-restart-leaves-a-closed-sheet-closed`
in mind: a sheet that the user closed must not open by itself.

## Acceptance

- [ ] After the steps above, the app shows that the text waits
- [ ] A kill before a returned sheet is up does not hide its text
- [ ] The reminder still opens its own task
- [ ] A test for each of the two kills fails on main

## Outcome

(filled in before moving to done/)
