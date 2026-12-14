# Tasks and lists live in SQLite

- **Status:** proposed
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
  repeating task make one next row.
- **Sync.** Our own small protocol, push and pull over HTTP. About 280
  lines in the spike. We rejected Evolu, PowerSync and Turso Sync.
  The spike report gives the reasons, one per option.
- **Driver.** `expo-sqlite`, which the app's Expo SDK ships.
- **Obsidian.** Athena writes a read-only markdown copy of tasks, lists
  and deeds with the same file names. Bases views, dashboards and
  links keep working.
- **Desktop.** The app's web build is the editing client. We rejected
  an Obsidian plugin that edits the store.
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
- The lane, the checked patch, the press file and the successor look
  have no job for tasks. The app deletes them in the last ticket.
- A task gets a stable row id. Today its id is the file's uri. Routes
  and notification payloads change, so the build is large.
- Sync runs at write time over the tailnet, not at the next Obsidian
  start.
- Agents on athena read and write rows over HTTP, with no markdown
  parser in the way.
- Someone who edits the Obsidian copy loses the edit. The exporter
  logs each such edit. We accept that. The copy allows no edits.
- We own the sync code. Clock skew is a known limit: a device whose
  clock lags by minutes loses a conflict it should win. The spike shows
  it. The guard against a clock far ahead is a ticket.
- Body text merges as one field, so two offline edits to one task body
  keep the later one. LiveSync's line merge does better here. We accept
  it because a task body is short.
- The central change feed grows with every edit. A weekly compaction
  keeps the latest change per field. The spike shows 106 rows down to 6.
- The markdown copy is also the way back. The export reads back as the
  same fields, so leaving SQLite costs one export.

The build is thirteen tickets, with the contracts change first. See
the spike report for the order and the numbers.
