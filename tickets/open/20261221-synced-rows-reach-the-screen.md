---
title: Synced rows reach the screen
created: 2026-12-21
priority: high
assignee:
pr:
depends: [20261214-tasks-read-from-the-db]
---

## Spec

`pullChanges` in `app/src/lib/sync/engine.ts` writes pulled rows to
the database. Nothing tells the screen. `announce()` in
`lib/sync/service.ts` only updates the sync status, and
`onTaskDbCommit` arms a push only.

Pulls also run only on open, on return to the front and from
Settings. A desktop or athena edit shows up only after the user
leaves the app and comes back.

The headless press pushes once and never pulls. It decides "skip if
done or moved" from a local copy that may be stale. Its later stamp
can then overwrite a tick or a move from another device.

- A commit from a pull invalidates the task read, so the rows on
  screen follow the database.
- Pull while the app is open, on a timer or a server signal. Pick
  one and record why.
- Decide whether the headless press pulls before it decides, and
  record the trade-off against its 10 s budget.

Also found, for the `20261214-*` chain owner:

- A task editor on the database has no compare step. A body edit
  pulled while the editor is open is overwritten on save.
- Two devices that reorder at once can write the same
  `sort_order`. Nothing breaks the tie.

## Acceptance

- [ ] A pulled change shows on screen with no user action.
- [ ] A desktop edit shows on an open phone within the chosen bound.
- [ ] The headless press choice is in an ADR.
- [ ] Tests cover a pull that changes a row on screen.

## Outcome
