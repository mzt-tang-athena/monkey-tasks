---
title: An Inbox note's edit survives a new activity
created: 2026-12-28
priority: normal
assignee: work-laptop
pr:
depends: [20261228-a-task-edit-survives-a-new-activity]
---

## Spec

Text typed in the Inbox note editor goes when Android recreates the
activity or kills the app. Back drops it too, and says nothing.

- Add an `inbox-note` draft. It holds the vault folder, the note's uri,
  the body, and the note's text when the edit began.
- A start opens the note editor over the Inbox tab.
- A note that changed elsewhere shows the conflict choices of today.
- A deleted note shows the toast from the task ticket.
- Cancel and Reload note drop the draft.

Back saves, as the Journal and the task sheet do. The operator chose
this on 2026-12-28. Cancel still discards.

The design is in `20261227-typed-text-survives-a-new-activity`.

## Acceptance

- [ ] A typed body comes back after a font size change, a killed process
  and a force-stop.
- [ ] A changed note offers its conflict choices with the draft shown.
- [ ] Back saves a changed note, and leaves an unchanged one alone.

## Outcome
