# How the app writes the vault today

This map lists every path that writes a note, as of 2026-12-11. ADR
`20261210-how-the-app-writes-the-vault` decides the model. Keep this
file current when a write path changes.

## One lane

```mermaid
flowchart LR
  tap[Tap, Journal, Inbox] --> vq[Vault queue, TanStack]
  vq --> lane[One vault lane]
  button[Button, Snooze sheet, Retry] --> kept[Press file]
  kept --> lane
  lane -->|read, patch, check| note[Note file]
  gate[Read gate] -. waits for .-> vq
  gate -. waits for .-> lane
  note --> ls[Obsidian and LiveSync]
```

- **Vault queue.** Every in-app write is a TanStack mutation in one
  scope, `VAULT_SCOPE`. It keeps tap order, the rows on screen and the
  failure list (ADR 0037).
- **Lane.** One plain module, `app/src/lib/vault/lane.ts`, runs each
  note write one job at a time. It needs no React and no query client.
- **One owner.** The vault queue's file work, the Journal, the Inbox
  and every reminder press run in the lane. A press and a tap can no
  longer write one note at once.
- A write leaves the lane before its alarms move, so no write waits for
  the alarm chain in `reminder-sync.ts`.

## A press is a file

`app/src/lib/alerts/press-file.ts` keeps each reminder press in its own
file, named after the press's key. The file is the press's one record,
waiting or landed.

- A button, the Snooze sheet and Retry each make a press. The press
  names the note, the action, the ring it answered and its press time.
- `keepPress` writes a temporary file, then moves it into place. A
  key that already has a file adds nothing. The headless task and
  the live listener then act on one press once.
- The ring leaves the tray once that file is in place, before the
  write starts. The lane runs the press after.
- `markPressLanded` writes the landed state. A landed file stays six
  hours, so a replay of the same press adds nothing.
- A press that fails records its failure, then its file goes. The same
  button acts again, and Retry makes a new press.
- `resumePresses` runs at each JavaScript start, from
  `app/src/stores/tasks/press-start.ts`. It hands every waiting press
  to the lane at once, and the lane orders them.
- `readJson` takes a whole temporary file with no target as the press,
  and drops a torn one. `listJson` and `deleteJson` list and remove a
  key's file and its temporary file.
- A press writes nothing when its note no longer rings at the pressed
  minute. A later edit is never undone.

## An unsaved Journal line is a file

`app/src/lib/journal/kept-lines.ts` keeps each unsaved Journal line in
its own file, in the same JSON store as the presses.

- Each key writes the file. A save writes it again just before it
  writes the note, in the form a failed save leaves.
- The file goes once the note holds the line.
- The next start hands every kept line to the Journal's save queue.
  The heal of a torn note runs first, because the queue waits for the
  lane before it reads.
- The queue looks for the line in the note before it writes. A line
  that landed is not written twice.
- A write that would take out text the app cannot place asks first.
- A save stops before the note when the app cannot write the file.
- A file names its vault root. A line of another root waits.

ADR `20261227-a-journal-line-is-kept-until-it-lands` holds the reasons.

## Typed text is a draft file

`app/src/lib/drafts` keeps unsaved text in a file until the user saves
it. That covers a capture, a new Inbox note, and a task's name and note.
It uses the same JSON store.

- Each key writes the file. An empty field removes it.
- The file goes once the note lands. A failed save keeps it.
- A start puts the newest text back in its field and writes no note.
- Text that a start keeps off screen gets a message with Open. That
  covers a start from an alert or a link, and every older draft.
- A draft's `place` says where the text is. A key sets `open`, a start
  sets `hidden`, and only the user sets `closed` or `sent`.
- Dismiss sets `closed` and keeps the text. It shows again under Add, in
  its task or in its note.
- Send sets `sent` and keeps the time. A start drops a `sent` draft when
  the vault holds its note, and tells of it when not.
- A capture goes to the list on its pill. When the kept list no longer
  exists, the pill shows the screen's own.
- A task's draft names its vault folder and its uri. It moves with a
  rename in the app, and goes with a delete.
- A task's draft holds the note's text when the edit began. The first
  save asks when that field changed on disk, or the task closed there.
- `use-task-drafts.ts` owns a task's draft. The sheet reads from it each
  time it opens. Discard on a failed save ends the draft there.
- A save that fails after the sheet closes shows a toast. Open brings the
  sheet back with the change and Retry. That covers every field.
- Every failed save waits in one queue, `lib/unsaved`. The last to fail
  shows on every tab, and the toast counts the others.
- A failed task or note from Add is a file of its own. `SendsProvider`
  reads those files at the start, and its Retry sends them.
- Text typed after that failure goes to a second file.
- A failed name, note body or Inbox note records its text, its time and
  the reason in the draft file. The message comes back after a restart.
- A start hides the draft before it opens the sheet. A sheet that
  crashes the app opens once, and the next start tells of the text.

ADRs `20261228-typed-text-is-a-draft-file-until-it-lands` and
`20270102-text-a-start-hides-gets-a-message` hold the reasons.

## A note write keeps its planned text

SAF has no atomic write. `write` in
`app/src/lib/vault/adapters/saf.ts` truncates the note, then writes
the bytes. A kill between the two leaves a short note. LiveSync would
save it as the newest version and spread it to every device.

- `keepPlannedWrite` in `planned-writes.ts` puts the note's new text
  in a file in the app's folder first. It writes a temporary file,
  then moves it into place.
- The write cuts the note only once that file is in place. When the
  app cannot keep the plan, the write fails and leaves the note alone.
- The plan goes once the bytes land, and when the app removes the
  note.
- `heal-start.ts` runs `healTornNotes` in the lane at each JavaScript
  start, before any press runs.
- A note that holds only the start of its plan, or nothing, is a torn
  note. The heal writes the whole plan with `writeNoteIfUnchanged`,
  so it writes only over the text it read.
- A note that changes between the heal's read and its write keeps the
  change. The plan waits for the next start, which reads the note
  again.
- A note that holds other text changed after the kill. The heal keeps
  that text and drops the plan.
- A plan file that will not read stays for the next start. Only a
  plan that reads and is not a whole plan goes.
- The heal looks for a note in its folder by a normal form of its
  uri. `canonicalDocumentUri` in `document-uri.ts` decodes the tree
  id and the document id, then encodes both again. `parentUri` cuts
  the folder from the same parse. A provider that spells the uri
  another way still finds the note.
- The tree id ends at the first `/document/`, so a raw document id
  may hold a folder named `document`.

The plan's move is not atomic. With `overwrite`, `moveSync` deletes
the old plan, then renames the temporary file onto it. A kill between
the two loses the plan, never the note. The write cuts the note only
after the move returns. The heal deletes a temporary file it finds.
Most often the note it planned for is still whole.

The old plan the move deletes can belong to a torn note. A heal that
fails keeps that plan, and the note stays torn. A save to that note
in the same session then replaces the plan. A kill inside that move
loses both, since the move deletes the old plan before the new one
lands. The next start deletes the temporary file and leaves the note
torn. That takes two failures in a row. A save that lands replaces
the old plan too, so its lines go either way. The kill adds only the
new save, as any kill before the cut does.

What the heal leaves open:

- Obsidian can start before the app. LiveSync then saves the torn
  note first. The healed note becomes the next version, and the torn
  one stays in LiveSync's history.
- An edit elsewhere that leaves only the start of the plan reads as
  torn. The heal writes the plan over it.
- The heal's check and its write are two steps, as for every write.
  An edit between them goes. The window runs from the check's read
  to the cut, and holds the plan's own write and move.
- A write that fails with an error keeps its plan too. When the note
  still holds the start of it, the next start writes it. The kept
  Journal line then finds its text in the note and goes.
- A write that fails after the cut leaves a short note until the next
  start. A save on that short note in the same session replaces the
  plan. The lost lines then stay lost.
- The plan goes once `writeBytes` and `close` return. The write does
  not read the note back: a provider that returns has the bytes.
- A note the heal cannot read keeps its plan for the next start. Only
  a note missing from its folder drops it.
- A create can die after SAF makes the empty file and before the app
  keeps the plan. It leaves an empty note.
- LiveSync can read the note between the cut and the bytes with no
  kill. The desktop then shows the short note until LiveSync saves the
  whole one.

## Reader and writer

`app/src/lib/vault/adapter.ts` splits the port in two:

- **Reader.** `list`, `read`, the folder lookups and the granted root.
  `useVault()` and `defaultAdapter()` hand out a reader, and tsc stops
  a `write` call on it.
- **Writer.** `write`, `create`, `remove` and `makeFolder`. Only a lane
  job holds it, through `runInLane`.
- A lint rule keeps the writer's import inside `lib/vault`. Together
  they keep every write in the lane.

## The read gate

`vaultIdle` in `read-gate.ts` waits for the vault queue and the lane.
It resolves when both are empty. A read awaits it before it touches the
folder.

A press runs outside the vault queue. The lane tells listeners when a
job starts and when its queue drains. One listener, mounted once in
`tasks-provider.tsx`, bridges the two:

- a start calls `deferRead` on the task read and does not await it;
- an idle with no vault mutation pending runs the deferred reads.

The listener covers the cached task read only. A press writes task
notes. The task editor reads the note again on each save. It refuses
with "The note changed on disk" when a field that the user changed has
changed there too. It refuses any edit when the task closed or opened
there since the sheet read it. The sheet then shows both values, with
`Keep mine` and `Use theirs`. `saveTaskEdit` takes the fields that the
user gave up as `taken`, and leaves them as the note has them. It takes
the note that the banner showed as `shown`, and asks again if any field
has moved since. `taskAfter` gives the task that a save would leave, and
the banner reads both answers from it. An edit never opens a task that
closed since the sheet read it. The tiles show
only the links under `## Reference`. `keepReferenceText` takes the other
lines there from the note, unless the user changed them in the note
editor.

## The checked patch

`patchTaskNote` in `app/src/stores/tasks/task-actions.ts` is the one
frontmatter write for a task note. It reads the file, applies an end
state to that text, and writes with `writeNoteIfUnchanged`. A file
another app changed between the read and the write means read and apply
again, up to three tries. The third failure is the write's failure. A
change the note already holds writes nothing, so a replay is safe. The
tick, untick, field change, reorder and its undo, and the reminder
writes all use it.

`writeNoteIfUnchanged` in `app/src/lib/vault/notes.ts` reads the file
and compares it with the text the caller started from. It writes only
on a match. SAF has no atomic compare-and-write, so a writer can still
land between that read and the write. The window is one read long.

## Every write

Each path reads and writes inside the lane.

| Write | Entry | Reads first | Stale guard | Retry |
| --- | --- | --- | --- | --- |
| Tick | `useTickTask`, `done` | note, fresh | checked patch, skip if done | three tries |
| Untick | `useTickTask`, `open` | note, fresh | checked patch, skip if open | three tries |
| Field change | `usePatchTask` | note, fresh | checked patch | three tries |
| Reorder | `useReorderSection` | each note | checked patch | three tries, then undo |
| Editor save | `saveTaskEdit` | note, fresh | same field or done state changed? then checked write | three tries, then editor shows it, draft file |
| Rename | `renameNote` | note, fresh | same field or done state changed? check, then create | three tries, then editor shows it, draft file |
| Capture | `createNote` | nothing | provider adds `(1)` | draft file |
| Evergreen drop | `useCreateNote` (tasks) | nothing | name claims | Retry |
| Delete | `useDeleteTask` | note, for Undo | same note and text? | toast |
| Restore | `useRestoreTask` | nothing | provider adds `(1)` | toast |
| Clear done | `useClearCompleted` | each note | still done? | Retry |
| Button Done | `performAlertPress` | note, folder | checked patch, skip if done or moved | press file |
| Didn't do | `performAlertPress` | note, folder | checked patch, skip if done or moved | press file |
| Later, Tomorrow | `performAlertPress` | note, folder | checked patch, skip if done or moved | press file |
| Journal line | `editNote` | whole note | note must equal page | kept line file |
| Inbox note save | `saveInboxNote` | editor's text | text check | editor shows it |
| Inbox note create | `createInboxNote` | nothing | provider adds `(1)` | draft file |
| Daily note create | `editNote` | the folder | drops its own `(1)` copy | kept line file |
| Folder create | `ensureFolder` | the folder | name checked, drops its own `(1)` copy | the write fails |

Notes on the table:

- "Note, fresh" means the write reads the file inside the lane, then
  patches only the lines it changes. A change another app made before
  that read survives. The checked patch reads again when one lands
  between the read and the write.
- An editor save, a rename, a delete and a tick in the app check the file
  first. It must still hold their own note. `onlyThisNote` in
  `app/src/lib/vault/only-this-note.ts` does that at each read. A new
  note that took the file's name stops the write with `NoteTakenError`.
  The app then reads the folder again. `sameNoteBetween` holds the rule.
  It cannot tell every two notes apart. A write can then still reach the
  new note. ADR `20261210-how-the-app-writes-the-vault` has each case.
- The screen names a tick's state from the row that it drew. A tick
  never works out its direction from the cache or the disk.
- A tick on a repeating task also creates the next note. Untick
  deletes that note when nobody edited it. The note must also be in the
  task's own folder (ADR 0027).
- The reminder writes are plain functions in `task-actions.ts`, so a
  tick and a button change a note the same way.
- "Moved" means the note no longer rings at the ring the press
  answered. The press writes nothing, and its file lands.
- A fresh tap, a retry after `SuccessorKeptError`, and a tick after an
  untick all need the same look. Each finds the kept note by its
  `recurrence previous` link. One row survives for it.
- The journal merges a block edit into the note's current bullets with
  the `from` lines. A changed note stops the save, and the page reads
  it again (ADR `20261127-journal-tap-to-write`).
- A block edit names its block by an address, the page's blocks
  around it. `findBlock` in `app/src/lib/journal/address.ts` finds it
  in the note the lane reads. It takes the block the note holds byte
  for byte, or one that one outside edit explains. Otherwise the save
  is stale.
- `ensureFolder` in `app/src/lib/vault/folders.ts` makes every
  folder the app makes: Tasks, Journal, Daily and Inbox. It reuses a
  folder that exists. After `makeFolder` it compares the name the
  provider gave with the name asked. On a rename it removes its own
  empty copy and uses the folder with the asked name. With no such
  folder, or with files in the copy, it throws `FolderNameError`. Then
  nothing writes into the renamed folder. It also refuses a name a
  provider may rewrite. Those are a slash, a trailing dot or space, a
  reserved Windows name and a name not in NFC.
- Each lane job leaves a numbered breadcrumb. The app log carries the
  same line, so one crash log holds one sequence for presses and taps.

## What each write sends

- Task writes patch frontmatter lines with `updateProperty`, and
  leave every other byte alone.
- The editor patches only the fields that the user changed. A changed
  note or reference replaces the whole body.
- A task edit goes into the note file alone. The app sends no task edit
  to athena yet, so no push can carry the whole task.
- The journal rewrites only the lines of one block.
- A create writes a whole new note. A rename is a create and a delete,
  because SAF has no rename.

## Where the ADRs are

- Direct file access: `0002-direct-vault-file-access`.
- The vault queue: `0037-writes-are-mutations-behind-a-vault-adapter`.
- Truncating writes and the heal: `0045-saf-write-truncates`.
- Repeating notes: `0027-recurring-occurrences-are-notes`.
- The one lane and the kept press:
  `20261210-how-the-app-writes-the-vault`.
- Buttons: `20261125-reminder-actions` and
  `20261125-reminder-buttons-run-in-the-background`.
- Drops: `20261124-a-drop-rebases-on-the-rows-it-shows` and
  `20261126-a-drop-and-its-write-share-a-commit`.
- Reads and the first frame: `20261125-notes-read-on-the-io-pool` and
  `20261126-a-cached-first-frame`.
- Journal: `20261112-journal-format`, `20261127-journal-tap-to-write`
  and `20261227-a-journal-line-is-kept-until-it-lands`.
