---
title: A task's name and note survive a new activity
created: 2026-12-28
priority: normal
assignee: work-laptop
pr: 397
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

- [x] A typed name and a typed note come back after a font size change.
- [x] They come back after a killed process and a force-stop.
- [x] A task that changed elsewhere refuses the first save.
- [x] A deleted task shows the toast, and Copy text copies the draft.
- [x] The tick keeps a typed name.

## Outcome

`use-task-drafts.ts` keeps the name and the note of the open task. The
task sheet opens with them after a start. ADR
`20261228-typed-text-is-a-draft-file-until-it-lands` has the rules.

A save refuses only when another device changed the same field. A new due
date on another device asks nothing, as the design said.

The work found a second loss, with no restart in it. The editor dropped
any change that the user made while an earlier one saved. It now writes
each one in turn. The tick waits for them, and stays off when a save
fails.

The first version kept the returned text in two places, and they drifted
apart. A failed tick wrote old text over new, and discarded text came
back. The hook is now the one owner. A test checks each way a draft ends
against each way the sheet opens.

The review found a third loss, which main has too. A save wrote every
field that the sheet held, and so erased a due date from another device.
Retry did the same. `saveTaskEdit` now writes only the fields that the
user changed, onto the text it reads from disk.

`20261228-a-failed-save-shows-after-the-sheet-closes` and
`20261228-retry-shows-the-other-value` cover the gaps that this left
open.
