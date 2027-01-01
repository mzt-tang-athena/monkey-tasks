---
title: A tick with a clashing name still finishes the task
created: 2027-01-02
priority: normal
assignee:
pr:
depends: []
---

## Spec

A tick can play its burst and still leave the task open.

1. Open a task and type a new name.
2. The other device renames the same task.
3. Tap mark done without leaving the name field first.
4. The sheet comes back with the question. The task is not done.
5. Tap `Keep mine`. The name saves. The task is still open.

You have to tick again, and nothing says so. With PR 420 the tick also
sounds and buzzes.

`tick` in `app/src/features/task-editor/task-editor-provider.tsx` closes
the sheet and waits for the save. When the save failed, it opens the sheet
again and forgets the tick.

## Acceptance

- [ ] The answer finishes the task, or the banner says that it stays open
- [ ] `Use theirs` follows the same rule as `Keep mine`
- [ ] A save that fails for another reason says the same
- [ ] The test fails on main

## Outcome

(filled in before moving to done/)
