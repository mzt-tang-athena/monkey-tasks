---
title: A restart leaves a closed sheet closed
created: 2027-01-01
priority: normal
assignee:
pr:
depends: []
---

## Spec
Type a task's name, and let its save fail. Close the sheet. A message
says that the task is not saved. Restart the app. The sheet opens on its
own, though the user had closed it. The message should come back instead,
as it does for a save that failed before the last restart.

The draft file has an `open` mark, which says that the sheet was open.
`type` and `settle` in `use-task-drafts.ts` set it, and nothing clears it
when the sheet closes. `returnedDraft` in `lib/drafts/returning.ts` reads
it at the next start.

## Acceptance
- [ ] After a failed save and a closed sheet, a restart shows the message
- [ ] A sheet that was open at the restart still comes back
- [ ] The first test fails on main

## Outcome
(filled in before moving to done/)
