---
title: A failed save shows after the task sheet closes
created: 2026-12-28
priority: normal
assignee: work-laptop
pr:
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

- [ ] A save that fails after the sheet closes shows on screen.
- [ ] One tap opens the task with the text and Retry.
- [ ] A failed due date and a failed list show too.

## Outcome
