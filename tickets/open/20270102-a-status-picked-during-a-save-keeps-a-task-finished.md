---
title: A status picked during a save keeps a task finished
created: 2027-01-02
priority: high
assignee:
pr:
depends: []
---

## Spec

A task finished on another device can open again with no question. It
takes a pick made while a save still runs.

1. The other device renames a task to `Call Gran` and finishes it.
2. Here, rename it to `Call Gran`.
3. Before that save ends, make it a deed and pick `Active`.
4. The note is an active deed with no `completed`. Nothing asked.

A test on the memory vault gave this result.

The first save has nothing new to write, so it passes and takes the
finished note as its base. `edited` in
`app/src/lib/vault/save-task-edit.ts` keeps a closed task closed only when
the base was still open. The second save starts from a closed base, so
the new status goes in.

The ADR amendment from PR 404 says that a status picked before you knew
the task had closed stays out. This path breaks that.

## Acceptance

- [ ] The finished task stays finished after these steps
- [ ] The app says that it cannot take the status
- [ ] A status picked on a task the sheet showed as closed still reopens it
- [ ] The test fails on main

## Outcome

(filled in before moving to done/)
