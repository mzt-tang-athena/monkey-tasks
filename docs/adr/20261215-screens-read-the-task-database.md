# Screens read the task database

- **Status:** accepted
- **Date:** 2026-12-15
- **Amends:** 20261126-a-cached-first-frame,
  20261214-tasks-live-in-sqlite

## Context

The screens read tasks, deeds, quests, series and lists from the
database now. We dropped the vault read for those rows. Three older
choices lose their reason.

- The cached first frame guessed at a slow, outside source.
  The database is local, fast and the truth.
- A granted folder gated the task read. The database needs no
  folder.
- A note that failed its schema showed in a repair notice. A row
  that fails the schema never enters the database.

## Decision

- **The database is the first frame.** On a phone the store opens
  the database at once. The first render draws those rows, with no
  cache file and no stale line.
- **Reads happen at three moments.** A sync pull, a press and a
  return to the app each read again. A write never does.
- **No granted folder for tasks.** The query key has no folder.
  Journal and Inbox keep the folder and their vault read.
- **The row cache file goes.** The dimmed rows go too, and the
  "Syncing your vault" line. Nothing on screen is old any more.
- **A broken note never becomes a row.** The import lists it as
  failed. The repair notice stays for a row the app cannot read.
  We found no such row, so no screen shows it today.
- **A failed note needs a home.** Ticket
  `20261215-failed-notes-need-a-home` decides where it shows.
- **No Dock folder.** A row exports to `Tasks` or `Deeds`. The
  import ignores the folder of the sample seed.
- **Tests seed the browser database.** A page with the test hooks
  on gets `globalThis.__tasks`, beside `globalThis.__vault`.
- **The seed comes from the sample notes.** The hooks read a row as
  its note and write a note as another app would. They can also fail
  or slow the next write.
- **A production web build has no hooks.** It starts empty.

We kept the first-frame read on the main thread. The alternative was
a skeleton, then rows a frame later. A skeleton says nothing, and
the cold-start numbers below show the read costs little.

## Cold start

We measured a release build on the emulator. It held 19 tasks and
9 lists, with 5 runs each. The table shows median ms.

| Stage | Before (vault) | After (db) |
| --- | ---: | ---: |
| First frame | 3463 | 3649 |
| Rows visible | 2843 | 2427 |
| Rows ready | 4210 | 2421 |

- **First frame is 186 ms later.** The runs spread over 834 ms
  under host load, so the change sits inside the noise.
- **Live rows come sooner.** Before, a cached frame showed at
  2843 ms and the vault read ended at 4210 ms. Now the live rows
  show at 2427 ms. The old gap of about 1.4 s no longer exists.

## Consequences

A cold start draws rows without a folder read or a cache file. A
phone with a bad grant shows its tasks.

A hand-broken note no longer shows in the app. Until the follow-up
ticket lands, the import report is the only place it shows.

A screen cannot tell a row from a pull from one it wrote. Both look
the same. That is the point of the database.
