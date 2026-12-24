---
title: Untick keeps a next row another device edited
created: 2026-12-24
priority: low
assignee:
pr:
depends: [20261214-task-writes-on-the-db]
---

## Spec

Found by the sync model, check
`finding-untick-removes-an-edited-next` in
`.claude/skills/check-sync-model`. It bites once task writes move to
the database.

`untickTask` in the contracts sync core removes a repeat's next
occurrence when none of its cells beats the tick's stamp. It looks only
at this device's copy. The replay shows a plain path.

1. You tick a repeating task on the phone. Both devices sync.
2. You move the next occurrence on the desk, and it syncs.
3. Before the phone pulls, you untick the task there. The phone
   sees no later stamp, so it removes the next row.
4. Both devices sync. The next row disappears, with the desk's
   edit.

The check counts an edit stamped after the tick and before the
untick's tombstone. TLC's shortest path has each device tick on its
own, then the phone edits before it sees the desk's untick.

The rule needs a look that holds across devices. Options for the
contracts ADR:

- The untick pulls before it decides. This narrows the gap, but an
  edit not yet pushed still loses.
- The untick never removes a row on its own. The next row stays
  until the user removes it.
- The tombstone loses to any edit stamped after the tick, when
  the core merges a pull.

The fix lands in contracts. Move this ticket there if its owner
prefers.

## Acceptance

- [ ] An untick never removes a next row that any device edited
  between the tick and the untick.
- [ ] The replay and the model check pass, with their expectations
  flipped to `pass`.

## Outcome
