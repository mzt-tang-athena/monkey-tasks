---
title: An Inbox note's edit survives a new activity
created: 2026-12-28
priority: normal
assignee: work-laptop
pr: 401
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

- [x] A typed body comes back after a font size change, a killed process
  and a force-stop.
- [x] A changed note offers its conflict choices with the draft shown.
- [x] Back saves a changed note, and leaves an unchanged one alone.

## Outcome

The Inbox note editor holds no copy of its text. `NoteEditsProvider`
owns each note's draft and its save. ADR
`20261228-typed-text-is-a-draft-file-until-it-lands` has the rules.

A start opens the Inbox tab, then the note with its text. Back saves,
and stays on the page when the save clashes or fails. A save that fails
after a link left the page says so in a toast.

The work found one more loss. A save on the web rewrote each Windows
line ending in the note. A save now changes only the lines the user
typed.
