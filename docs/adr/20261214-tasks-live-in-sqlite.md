# Tasks and lists live in SQLite

- **Status:** accepted
- **Date:** 2026-12-14
- **Amends:** 0002 (direct vault file access), 0003 (offline first, no
  backend)

## Context

A task is a markdown file that more than one program can rewrite.
The app writes it. Obsidian and LiveSync write it. ADR
`20261210-how-the-app-writes-the-vault` and PRs 295 to 303 spent a
week making that safe. Four causes made 17 of 26 past write bugs. Each
one comes from the file being the shared truth.

Two more facts shape the choice. No note links to any task. A task
note is a record, and Obsidian's file handling adds nothing to it. And
LiveSync sees an app write only when Obsidian next starts, so a phone
edit can sit unsynced for hours.

The spike in `docs/spike-tasks-in-sqlite.md` built two sync shapes and
measured both. It imported the live vault and exported it again. All
107 notes came back with every field and body equal.

## Decision

Tasks and lists live in a SQLite file in the app's private folder.
A small server on athena holds the central copy. The app pushes after a
write and pulls when it opens.

- **Merge.** Last write wins per field, ordered by a hybrid logical
  clock. A delete is a tombstone field. Two devices that tick one
  repeating task for one due day make one next row.
- **Sync.** Our own small protocol, push and pull over HTTP. About 250
  lines in the spike. We rejected Evolu, PowerSync and Turso Sync.
  The spike report gives the reasons, one per option.
- **Driver.** `expo-sqlite`, which the app's Expo SDK ships.
- **First import.** It runs on athena, so every id comes from one
  place. Phones then pull.
- **Clock.** Each sync learns the offset between the device clock and
  athena's clock. A device stamps with the corrected time. A phone with
  a slow clock no longer loses a conflict it should win.
- **Dangling links.** A `recurrence previous` name with no note stays
  in `extra`. The export puts it back. Five exist today.
- **Network.** Sync rides the tailnet, as LiveSync does. The phone needs
  the tailnet to sync.
- **Obsidian.** Athena writes a read-only markdown copy of tasks and
  lists with the same file names. Deeds join the copy with the deeds
  ticket, so no note has two writers. Bases views, dashboards and
  links keep working.
- **Desktop.** The app's web build is the first editing client. An
  Obsidian plugin follows as its own ticket.
- **Stays markdown.** The Journal and the Inbox. ADRs 0002 and 0003
  still hold for them.

Amendment to 0002: tasks and lists no longer use the vault folder
as their store. The vault adapter stays for the Journal and the Inbox.

Amendment to 0003: athena now runs one small server for the app. The
app still works offline. SQLite on the phone is the working truth, so a
dead athena delays sync and nothing else.

We rejected staying on markdown with the lane. The lane fixes the
causes it covers. It leaves LiveSync's late pickup. It leaves a line
merge that can stop on a dialog. It leaves the SAF cost of every read
and write.

## Consequences

- A tick, a drop and a press are one transaction. A kill leaves the
  whole write or none of it. The spike proved this at three kill points.
- The task use of the lane, the checked patch, the press file and the
  successor look goes. The app deletes it in the last ticket. The
  lane, the press file and the read gate stay for the Journal, the
  Inbox and the alert stores.
- A task gets a stable row id. Today its id is the file's uri. Routes
  and notification payloads change, so the build is large.
- Sync runs at write time over the tailnet, not at the next Obsidian
  start.
- Agents on athena read and write rows over HTTP, with no markdown
  parser in the way.
- Someone who edits the Obsidian copy loses the edit. The exporter
  logs each such edit. We accept that. The copy allows no edits.
- We own the sync code. The spike shows clock skew: a device whose
  clock lags by 10 minutes loses a conflict it should win. The clock
  offset fixes that, and the sync core ticket builds it. A guard
  against a clock far ahead is in the same ticket.
- Body text merges as one field, so two offline edits to one task body
  keep the later one. LiveSync's line merge does better here. We accept
  it because a task body is short.
- The central change feed grows with every edit. A weekly compaction
  keeps the latest change per field. The spike shows 106 rows down to 6.
- The markdown copy is also the way back. The export reads back as the
  same fields, so leaving SQLite costs one export.

The build is thirteen tickets, with the contracts change first. See
the spike report for the order and the numbers.

## Amendment, 2026-12-14: the operator's calls

The operator accepted the move with our own sync. Two calls changed
the proposal.

- Deeds move too. The deeds ticket no longer waits for a yes.
- Desktop gets both clients, web build first. An Obsidian plugin
  comes later, in ticket `20261214-obsidian-plugin-for-tasks`.
- The plugin may edit the store. It may also show a task or deed
  that a note names with a short reference. The plugin ticket
  designs that syntax.

## Amendment, 2026-12-15: the driver pin

- `expo-sqlite` stays at exactly 58.0.13. Version 58.0.19 ships a
  prebuilt library that calls a runtime `expo-modules-core` lacks.
- `expo.install.exclude` in `app/package.json` makes
  `npx expo install --fix` skip the package. The README says why.
- Unpin it when the Expo SDK moves and the build passes on the new one.
- The sync client's choices are in `20261215-app-sync-client`.

## Amendment, 2026-12-15: who names a task

The first seam PR needs an id rule before the database exists.

- The store names every task. A caller never picks an id.
- The vault store names a task by its note uri, as the app did.
- The database store will name it by its contracts row id.
- A row that has not landed holds a pending id. Nothing durable
  carries it: alarms, presses, acks and failures use the landed id.
- A rename gives the task the uri of its new file. A screen
  that held the old id follows it to the new one.
- The editor saves against a hash of the whole note.
- A same-length edit made on disk still refuses the save.

We rejected a map from a first id to the current uri. It kept ids
stable on screen. It broke a press on a captured task and on a
renamed one, because a cold start has no map.

We also do not migrate old alarm ids. The first launch after the
cutover cancels every ring and clears old press, ack and failure
records. Then it plans the alarms again from the database. The
cutover ticket holds that step. The cost is one launch where a ring
may arrive late.

## Amendment, 2026-12-15: the screens read and write the database

The app's screens read and write the task database now (PRs 314 and
315). We deleted the vault task read, the vault store, the lane bridge
and the row cache. Journal, Inbox and References keep the vault.
The press file stays until `20261214-presses-and-alarms-on-the-db`.
The store edits a row as note text, per ADR
`20261215-the-task-store-edits-rows-as-text`.

## Amendment, 2026-12-16: presses run on the database

Ticket `20261214-presses-and-alarms-on-the-db` deleted the press file
and its claim logic. The alert stores keep their files.

- A press commits in one transaction, then clears its ring.
- A kill between the two leaves a ring that a replay ends.
- A kill before the commit loses that tap. The ring stays, so a
  second press lands. No press file resumes it any more.
- Notification payloads carry the row id.
- Alarm moves read the rows again after the commit.
- `acked.ts` keeps ring groups for 20 minutes.
- `action-failures.ts` keeps a failed press until the app shows it.
- Both use `json-store.ts`, which keeps read and write only.

## Amendment, 2026-12-16: deeds join the read-only copy

The deeds ticket settled its open questions.

- The import already made deed rows: a task with kind `deeds`. On a
  copy of the vault, all 61 deeds imported and no note failed.
- The export writes deeds too. It keeps each deed's name, so all 41
  wikilinks from 20 notes still resolve by name.
- The copy writes the folders the live notes use: `Tasks/`,
  `Tasks/Lists/` and `Deeds/`. Contracts holds them in
  `exportFolders`.
- Ticket `20261130-vault-moves-to-dock` waits on the operator's yes.
  No folder moves now, and the folder constant does not change.
- When the Dock move lands, `exportFolders` in contracts becomes one
  `Dock` folder. The app already owns `Dock/` paths.
- That move also needs one cleanup of marked copies under the retired
  folders. The delete scan walks only the current export folders.
- The Board reads rows. A phone app pulled the rows from a scratch
  server and showed all 61 deeds.
