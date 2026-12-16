# How the app writes today

This map lists every path that writes, as of 2026-12-16. Tasks, deeds,
quests, series and lists write rows to the SQLite database. The
Journal and the Inbox still write notes in the vault. ADR
`20261214-tasks-live-in-sqlite` decides the task side. ADR
`20261210-how-the-app-writes-the-vault` decides the vault side. Keep
this file current when a write path changes.

## Task rows

```mermaid
flowchart LR
  tap[Tap, drop, capture, editor] --> vq[Vault queue, TanStack]
  vq --> store[Task store]
  button[Button, Snooze sheet, Retry] --> press[performAlertPress]
  press --> store
  store -->|one transaction| db[(tasks.db)]
  db --> sync[Sync to athena]
  sync --> md[Markdown copy, Obsidian]
```

- **Vault queue.** Every in-app task write is a TanStack mutation in
  one scope, `VAULT_SCOPE`. The name is old. The queue keeps tap order,
  the rows on screen and the failure list (ADR 0037).
- **Task store.** `createDbTaskStore` runs each write in one
  `BEGIN IMMEDIATE` transaction. A write that fails rolls back whole.
  A killed process leaves the old rows or the new ones, never a mix.
- **No lane for tasks.** Tasks use no vault lane, checked patch or
  re-read. A row has no file to change under it.
- **The store edits text.** It renders the row as note text and applies
  the old pure text change. It parses the result and writes only the
  cells that differ (ADR `20261215-the-task-store-edits-rows-as-text`).
- **Reads.** The read gate still makes a read wait for the queue.
  After a write the screen never reads. A sync pull and a press that
  ran outside the queue each ask for one read.
- **Sync.** A commit tells the sync service to push. The markdown copy
  in Obsidian comes from the server's export, not from the app.

## A press is one transaction

Every reminder press runs `performAlertPress` in
`app/src/stores/tasks/alert-actions.ts`. The press file went.

- A button, the Snooze sheet and Retry each make a press. The press
  names the row id, the action, the ring it answered and its time.
- `store.press` runs in one transaction. The end state is the row's
  state, so a repeated press writes nothing.
- The press writes its end state first, then clears the ring from the
  tray. A kill between the two leaves the ring. A replay of the press
  ends it.
- The alarms then move after the commit, in press order. Each move
  reads the rows again with `store.rows`, so a later edit is not
  undone.
- A press writes nothing when its task no longer rings at the pressed
  minute. Its ring leaves the tray, and the app records no failure.
- A press that fails records its failure and posts a notice. The same
  button acts again, and Retry makes a new press.
- The headless task (`alert-task.ts`), the listener in `_layout.tsx`
  and the Snooze sheet all call the same function. Two deliveries of
  one press both find the row in its end state.
- A press never waits for the vault lane. The lane holds only
  Journal and Inbox writes.
- Notification payloads carry the row id, which never changes.

## The alert stores

`app/src/lib/alerts/json-store.ts` keeps one small JSON file in the
app's folder, written to a temporary file then moved into place.

- **Acks.** `acked.ts` remembers each ring group an app or press
  cleared, for 20 minutes. A rebuild after a restart cannot ring it
  again.
- **Action failures.** `action-failures.ts` keeps a failed press until
  the app shows it and the operator dismisses or retries it.
- The press file went, and `listJson` and `deleteJson` with it. Those
  two stores use only read and write.

## The vault lane

Journal and Inbox writes keep the lane in `app/src/lib/vault/lane.ts`.
It runs each note write one job at a time. The reader and writer split
in `adapter.ts` stays: only a lane job holds the writer.

## The read gate

`vaultIdle` in `read-gate.ts` waits for the vault queue and the lane.
It resolves when both are empty. A task read awaits it before it
touches the database, so a read never lands over a write.

## Every write

| Write | Entry | Store call | Stale guard |
| --- | --- | --- | --- |
| Tick, untick | `useToggleTask` | `tick` | skip if already there |
| Field change | `usePatchTask` | `patch` | none |
| Reorder | `useReorderSection` | `reorder` | none |
| Editor save | `useEditTask` | `saveEdit` | revision of the text |
| Capture | `useCaptureTask` | `create` | counter on a taken name |
| Evergreen drop | `useEvergreen` | `placeOccurrence` | counter on a taken name |
| Delete | `useDeleteTask` | `remove` | none |
| Restore | `useRestoreTask` | `restore` | counter on a taken name |
| Clear done | `useClearCompleted` | `clearCompleted` | still done? |
| Button Done, Didn't do, Later | `performAlertPress` | `press` | skip if done or moved |
| Journal line | `editNote` | vault lane | note must equal page |
| Inbox note save | `saveInboxNote` | vault lane | text check |
| Inbox note create | `createInboxNote` | vault lane | provider adds `(1)` |
| Daily note create | `editNote` | vault lane | drops its own `(1)` copy |

Notes on the table:

- A tick on a repeating task also writes the next row, in the same
  transaction, with contracts `tickTask`. Untick takes it back with
  `untickTask` when nobody edited it (ADR 0027).
- A kind change replaces the row and points links at the new id.
- A rename sets `title`. The row keeps its name.
- "Moved" means the task no longer rings at the ring the press
  answered. The press writes nothing, and its file lands.
- The journal merges a block edit into the note's current bullets with
  the `from` lines. A changed note stops the save, and the page reads
  it again (ADR `20261127-journal-tap-to-write`).
- Each lane job leaves a numbered breadcrumb.

## Where the ADRs are

- Direct file access: `0002-direct-vault-file-access`.
- The vault queue: `0037-writes-are-mutations-behind-a-vault-adapter`.
- Truncating writes: `0045-saf-write-truncates`.
- Repeating notes: `0027-recurring-occurrences-are-notes`.
- The one lane and the kept press:
  `20261210-how-the-app-writes-the-vault`.
- Buttons: `20261125-reminder-actions` and
  `20261125-reminder-buttons-run-in-the-background`.
- Drops: `20261124-a-drop-rebases-on-the-rows-it-shows` and
  `20261126-a-drop-and-its-write-share-a-commit`.
- Reads and the first frame: `20261126-a-cached-first-frame`, which
  the database read amends.
- Tasks in the database: `20261214-tasks-live-in-sqlite` and
  `20261215-the-task-store-edits-rows-as-text`.
- Journal: `20261112-journal-format` and
  `20261127-journal-tap-to-write`.
