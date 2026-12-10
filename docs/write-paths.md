# How the app writes the vault today

This map lists every path that writes a note, as of 2026-12-10. ADR
`20261210-how-the-app-writes-the-vault` decides what replaces it.
Keep this file current when a write path changes.

## Two queues

```mermaid
flowchart LR
  tap[Tap in the app] --> vq[Vault queue]
  sheet[Snooze sheet] --> ac[Alarm chain]
  retry[Failure list Retry] --> ac
  button[Reminder button] --> ac
  vq --> saf[SAF file]
  ac --> saf
  saf --> ls[Obsidian and LiveSync]
```

- **Vault queue.** Every in-app write is a TanStack mutation in one
  scope, `VAULT_SCOPE`. Writes run one at a time, in tap order
  (ADR 0037).
- **Alarm chain.** A reminder button runs `performAlertPress` on the
  `inTurn` chain in `reminder-sync.ts`. That chain is not the vault
  queue. The Snooze sheet and the failure Retry use it too.
- A press runs as Android's headless task when no screen is in
  front. With the app in front, the listener in `_layout.tsx` runs
  it. `claimPress` in `handled.ts` stops a press that arrives twice.
- The two queues can write one note at the same time. The text check
  guards only some writes: a tick, the presses, the editors and the
  Journal. Untick, a field change, a reorder and a delete have no check.

## The text check

`writeNoteIfUnchanged` in `app/src/lib/vault/notes.ts` reads the file,
compares it with the text the caller started from, and writes only on
a match. SAF has no atomic compare-and-write, so a writer can still
land between that read and the write. The window is one read long.

## Every write

| Write | Entry | Reads first | Stale guard | Retry |
| --- | --- | --- | --- | --- |
| Tick | `useToggleTask` | note, fresh | text check, skip if done | Retry reruns |
| Untick | `reopen` | note, fresh | none | Retry reruns |
| Field change | `usePatchTask` | note, fresh | none | Retry reruns |
| Reorder | `useReorderSection` | each note | none | undo, then Retry |
| Editor save | `saveTaskEdit` | editor's text | text check | editor shows it |
| Rename | `renameNote` | editor's text | check, then create | editor shows it |
| Capture | `createNote` | nothing | provider adds `(1)` | capture bar |
| Evergreen drop | `useCreateNote` (tasks) | nothing | name claims | Retry |
| Delete | `useDeleteTask` | note, for Undo | none | toast |
| Restore | `useRestoreTask` | nothing | provider adds `(1)` | toast |
| Clear done | `useClearCompleted` | each note | still done? | Retry |
| Button Done | `performAlertPress` | note, folder | text check, skip if done | press record |
| Didn't do | `performAlertPress` | note, folder | text check, skip if done | press record |
| Later, Tomorrow | `performAlertPress` | note, folder | text check | press record |
| Journal line | `editNote` | whole note | note must equal page | page keeps text |
| Inbox note save | `saveInboxNote` | editor's text | text check | editor shows it |
| Inbox note create | `createInboxNote` | nothing | provider adds `(1)` | editor shows it |
| Daily note create | `editNote` | the folder | drops its own `(1)` copy | page keeps text |

Notes on the table:

- "Note, fresh" means the write reads the file inside the queue, then
  patches only the lines it changes. A change another app made before
  that read survives.
- A tick on a repeating task also creates the next note. Untick
  deletes that note when nobody edited it (ADR 0027).
- The reminder writes are plain functions in `task-actions.ts`, so a
  tick and a button change a note the same way.
- The journal merges a block edit into the note's current bullets with
  the `from` lines. A changed note stops the save, and the page reads
  it again (ADR `20261127-journal-tap-to-write`).

## What each write sends

- Task writes patch frontmatter lines with `updateProperty`, and
  leave every other byte alone.
- The editor replaces the whole body, and patches its fields.
- The journal rewrites only the lines of one block.
- A create writes a whole new note. A rename is a create and a delete,
  because SAF has no rename.

## Where the ADRs are

- Direct file access: `0002-direct-vault-file-access`.
- The vault queue: `0037-writes-are-mutations-behind-a-vault-adapter`.
- Truncating writes: `0045-saf-write-truncates`.
- Repeating notes: `0027-recurring-occurrences-are-notes`.
- Buttons: `20261125-reminder-actions` and
  `20261125-reminder-buttons-run-in-the-background`.
- Drops: `20261124-a-drop-rebases-on-the-rows-it-shows` and
  `20261126-a-drop-and-its-write-share-a-commit`.
- Reads and the first frame: `20261125-notes-read-on-the-io-pool` and
  `20261126-a-cached-first-frame`.
- Journal: `20261112-journal-format` and
  `20261127-journal-tap-to-write`.
