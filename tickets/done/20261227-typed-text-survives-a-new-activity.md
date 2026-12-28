---
title: Typed text survives a new activity
created: 2026-12-27
priority: normal
assignee: work-laptop
pr: 394
depends: []
---

## Spec

Type a task in capture, then change the font size in Android's
settings. Android recreates the activity. The app comes back on Lists
with the sheet closed, and it has lost the text. The task editor loses
a new name or a new note the same way.

Font size, bold text, display size and language all recreate the
activity. A process that Android kills in the background loses the
text too.

Each field keeps its text in React state only:

- Capture: `features/capture/hooks/use-capture-draft.ts`.
- The task name: `features/task-editor/components/editor-sheet.tsx`.
- The task's note: `features/task-editor/components/note-editor.tsx`.

The Journal lost its unsaved line too. PR 386 fixes that part: it
keeps the line in a file on each key.

- Keep the text of these three fields outside React, and offer it back.
- Decide what opens after the change: the same sheet, or Lists with
  the draft in reach.
- Cover a killed process, not only a setting. A longer
  `android:configChanges` list does not help there.

## Design

Approved on 2026-12-27 as three PRs. This ticket covers the first:
capture and the Inbox add-note sheet. ADR
`20261228-typed-text-is-a-draft-file-until-it-lands` records what the
first PR built, and wins where this text differs.

The rule: a draft comes back in the field that lost it. The app writes
nothing to the vault until the user saves. No start replays a save.

The Inbox add-note sheet and the Inbox note editor lose text the same
way, so this covers five fields.

### What a draft is

A draft is text the user typed that no note holds yet. Each field has one
record, and `kind` says which field it belongs to.

| Kind | Item | What it holds |
|---|---|---|
| `capture` | None. One each for Lists and Planner | Text, list, references, the Planner's day |
| `new-note` | None | Title and body |
| `task-name` | Vault folder and task uri | The name, and the task's file text at the start |
| `task-note` | Vault folder and task uri | The note, and the task's file text at the start |
| `inbox-note` | Vault folder and note uri | The body, and the note's file text at the start |

Each record also holds the time of its last key, and whether its screen
was open. Text that matches the item is not a draft.

### One store

One new module, `lib/drafts`, serves all five fields: read, keep, drop.
It writes through `lib/alerts/json-store.ts`, the file store that the
Journal and the reminder presses use. Each draft has its own file, and
each key writes it. A kill in the middle of a write costs the last key
at most.

It does not share `lib/journal/kept-lines.ts`. That file holds block
addresses and save attempts, which exist to replay a save.

The file is the only copy outside React. A new activity and a new
process both read it, so there is no second path.

### When a draft ends

- The note holds the text. A failed save keeps the draft.
- The user undoes the change by hand, or empties a new draft.
- The user discards it, as this table says.

| Field | Discards | Keeps |
|---|---|---|
| Capture | Emptying it | Closing the sheet, with a tap outside it too. A failed send, or an alert that takes over |
| Add note | Emptying it | Closing the sheet, as today |
| Task name and note | Deleting the task | A failed save. Closing saves, as today |
| Inbox note | Cancel, or Reload note | A failed save. Back saves |

Two paths that lose text today change with it:

- Add after a failed capture shows that text again.
- The task sheet's tick saves a typed name first.

A rename in the app gives the task a new uri, so its drafts move too.

A kill can land after a save and before its draft file goes. The app
then drops the draft when the item already holds the text. A capture has
no item, so its text shows again beside the task it made. The user
empties it. The app never sends it.

### What the user sees

A start opens the newest draft whose screen was open. The text is in its
field, with the caret at the end and no message. An older draft waits in
its own field. When an alert started the app, the alert wins.

| Draft | Opens |
|---|---|
| Capture | Its sheet, on Lists or on the Planner at the draft's day |
| Add note | Its sheet, on the Inbox tab |
| Task name | The task sheet, over Lists |
| Task note | The note editor, over the task sheet |
| Inbox note | The note editor, over the Inbox tab |

**Another device changed the item.** The user's text shows. The first
save refuses, through the guard that each editor has now. The Inbox
editor offers Save a copy, Reload note and Keep editing. The task sheet
says "The note changed on disk" and offers Retry. A task draft compares
its own field only, so a new due date asks nothing.

**Another device deleted or renamed the item.** A toast says the app
cannot find it. It offers Copy text and Discard, and stays until a tap. It waits
for a good read of the vault, so a slow or failed read never shows it.

### Back in the Inbox note editor

Back saves, and leaves once the note holds the text. With no change it
leaves at once. A conflict or a failed save stays on the page. Cancel
still discards. The operator chose this on 2026-12-28.

| Screen | Back before this work |
|---|---|
| Journal | Saves |
| Task sheet and its note | Saves |
| Inbox note editor | Discards, and says nothing |

Two other answers lost:

- Keep the draft: the card shows old text, so it looks lost.
- Ask: one more tap on each exit. No other screen asks.

### Privacy and tidiness

- The files sit in the app's private folder.
- A file name holds the kind and a hash, never a title.
- A log line names the kind, never the text or the uri.
- No draft expires by age. That would lose text in silence.
- A start drops a file it cannot parse, and logs the kind.
- A draft of another vault folder waits for that folder.

Backups skip these files. The rules that `expo-secure-store` adds back
up shared preferences and nothing else. Two release APKs built this week
carry those rules for cloud backup and device transfer. A plugin default
is the only thing that sets them, so the release smoke will check them.

### Callers and size

App code only, without tests. The counts are estimates.

| PR | Touches | Lines |
|---|---|---|
| 1. The store, the reopening, capture, add note | `lib/drafts`, `app/_layout.tsx`, the Lists and Planner routes, `dock-slot.ts`, `capture-dock.tsx`, `use-capture-sheet.ts`, `use-capture-draft.ts`, `use-note-sheet.ts` | 320 |
| 2. Task name, task note, the toast for a gone item | `task-editor-provider.tsx`, `editor-sheet.tsx`, `note-editor.tsx` | 170 |
| 3. Inbox note editor and its Back | `note-editor-screen.tsx` | 80 |

That is about 570 lines, so it goes in three PRs. This ticket becomes
the first, and two child tickets depend on it. PR 3 waits for PR 392,
which changes the same file. No PR touches the Journal.

### Accepted limits

- The caret and the scroll position do not come back.
- Search fields and the pickers' own fields keep no draft.
- Two web tabs share one capture draft.

## Acceptance

Narrowed on 2026-12-28 to the first PR. The task's name and note moved
to `20261228-a-task-edit-survives-a-new-activity`. The Inbox note editor
moved to `20261228-an-inbox-edit-survives-a-new-activity`.

- [x] Type in capture, change the font size, and the text is still
  there to send.
- [x] The same holds for the Inbox add-note sheet.
- [x] The same holds after Android kills the app in the background.
- [x] A sent or emptied draft does not come back.

## Outcome

`app/src/lib/drafts` keeps each unsaved capture and new Inbox note in
its own file. A start opens the sheet that was open, with its text. ADR
`20261228-typed-text-is-a-draft-file-until-it-lands` has the rules.

Closing the capture sheet keeps the text, as the add-note sheet does.
The code differs from the design in two ways. A draft marks itself
closed before a start opens it, so a draft that crashes the app opens
once. A file with no readable text stays on disk.

The review of PR 394 added three rules. The pill names the list a capture
goes to. A link the user tapped wins, as an alert does. The app log never
holds the name of a new note. It also opened four tickets:
`20261228-an-old-link-does-not-open-again`,
`20261228-a-draft-that-crashes-its-sheet-steps-aside`,
`20261228-the-app-log-names-no-task` and
`20261228-a-full-disk-warns-while-you-type`.

The tests found three ways that main loses text with no kill at all.
Each has a test that fails on main:

- Add after a failed capture clears its text.
- A capture that saves takes the text typed after it.
- A note that saves takes the text typed after it.
