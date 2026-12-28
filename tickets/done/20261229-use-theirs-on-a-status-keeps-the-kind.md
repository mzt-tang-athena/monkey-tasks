---
title: Use theirs on a status keeps the kind you picked
created: 2026-12-29
priority: low
assignee: work-laptop
pr: 404
depends: [20261228-retry-shows-the-other-value]
---

## Spec

A new status can bring a new kind with it. When another device changes
the status too, the banner asks about Status alone. `Use theirs` then
drops the kind as well, and the banner does not say so.

The reverse is also silent. After `Use theirs` on a kind, a later
`Keep mine` can leave out a status that no longer fits the kind.

`keptEdit` in `app/src/lib/task-edit.ts` decides which fields stay.
`clashOf` in `app/src/features/task-editor/lib/clash.ts` builds the
banner from it.

## Acceptance

- [x] The banner names each field that an answer drops.
- [x] A test covers a kind and status picked together, with another
      device's status in the note.

## Outcome

`Use theirs` still drops a kind that cannot hold the other device's
status. The banner now shows it, as a Kind line beside the Status line.
The banner shows every field that differs between the two answers. The
same rule covers a kind lost with a date or a repeat.

A later `Keep mine` that needs a kind the user gave up shows that kind
again. When both devices made the task a deed, `Use theirs` now keeps
the other device's status. It wrote Backlog before.
