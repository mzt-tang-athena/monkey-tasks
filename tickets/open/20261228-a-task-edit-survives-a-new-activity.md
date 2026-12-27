---
title: A task's name and note survive a new activity
created: 2026-12-28
priority: normal
assignee:
pr:
depends: [20261227-typed-text-survives-a-new-activity]
---

## Spec

A new name or note typed in the task editor goes when Android recreates
the activity or kills the app. The first ticket adds the draft files and
the return to a sheet. This one adds two kinds of draft to them.

- `task-name` holds the vault folder, the task's uri, the name, and the
  task's text when the edit began.
- `task-note` holds the same, with the note in place of the name.
- A start opens the task sheet over Lists, and the note editor over it.
- The first save uses the guard the editor has now.
- A rename in the app moves the task's drafts to the new uri.
- Deleting the task drops its drafts.

The sheet's tick drops a name the user typed and has not saved. Prove it
with a failing test, then save the name first.

Another device can delete or rename the task. After a good read of the
vault, a toast says the app cannot find it. It offers Copy text and
Discard, and stays until a tap.

The design is in `20261227-typed-text-survives-a-new-activity`.

## Acceptance

- [ ] A typed name and a typed note come back after a font size change.
- [ ] They come back after a killed process and a force-stop.
- [ ] A task that changed elsewhere refuses the first save.
- [ ] A deleted task shows the toast, and Copy text copies the draft.
- [ ] The tick keeps a typed name.

## Outcome
