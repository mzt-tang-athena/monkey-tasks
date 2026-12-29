---
title: A tap or a tick reaches its own task
created: 2026-12-29
priority: high
assignee: work-laptop
pr:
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
- [ ] No two rows share an id, after any mix of changes and restarts
- [ ] A tick, edit, delete, undo and drag write only their own file
- [ ] A reminder opens its task, warm or killed, made here or not
- [ ] A reminder opens its task after a rename
- [ ] A saved row list from v1.5.1 with shared ids starts clean
- [ ] A reminder that an older version set still opens its task
- [ ] An open sheet keeps its task when the task's file moves
- [ ] An emulator journey fails on main and passes here

## Outcome
