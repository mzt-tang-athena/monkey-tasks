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

The spike in `docs/history/spike-tasks-in-sqlite.md` built two sync shapes and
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
  `npx expo install --fix` skip the package.
  `docs/reference/architecture.md` says why.
- Unpin it when the Expo SDK moves and the build passes on the new one.
- The sync client's choices are in `20261215-app-sync-client`.

## Amendment, 2026-12-28: the page waits by the clock

In a browser the page waits for the database worker in a loop. The
pinned `expo-sqlite` gives up after one million turns. That is 19 to
23 ms on a fast laptop. A stalled storage write takes longer, so the page
reported a healthy database as broken.

- We keep our own wait in `app/src/lib/task-db/worker-channel.ts`. It
  gives up after 15 seconds, as `expo-sqlite` 58.0.18 does.
- It also reports a worker script that fails to load. None
  of the 12 releases from 58.0.13 to 59.0.3 does. We searched each one
  for a listener on the worker's `error` event. Newer releases do report
  WebAssembly that fails to load. Ours already returns that error.
- After one timeout the page ends the worker, and every later call fails
  at once with the same message. A late answer could otherwise land a
  statement the page had given up on.
- The page asks for a reload, because `expo-sqlite` keeps its worker
  private and cannot start a second one. The file is free about 2
  seconds after the worker ends. A hung worker left alone keeps it.
- `app/metro.config.js` swaps the file in on the web only. The phone
  calls SQLite directly and has no such wait.
- We rejected the upgrade alone for now. From 58.0.15, the Android
  library calls a method that `expo-modules-core` 58.0.23 lacks. It
  needs the whole SDK move, which PR 335 holds.
- We rejected `patch-package`. A linked worktree shares its
  `node_modules` files, and its setup reinstalls only when the lockfile
  moves. A changed patch would go unapplied.
- When the SDK moves, a unit test fails and says to use their wait. Our
  handling of a lost worker stays.

## Amendment, 2026-12-28: one buffer for every answer

`expo-sqlite` makes a new 1 MiB shared buffer for each synchronous call.
Chrome lets a page hold about 8 GiB of them, and frees one only after the
page's own code pauses. One change takes 23 or 24 calls, and a page of
500 changes never pauses. Chrome landed 320 changes and failed on 400.
None of the 400 stayed, and each reload started again from 0.

- `worker-channel.ts` now uses one buffer for every answer. It starts at
  1 MiB. The worker grows it for a longer answer, up to 64 MiB.
- Past 64 MiB the call fails and names the length. The same holds in a
  browser that cannot grow a shared buffer. No answer is ever cut.
- Reuse is safe because the page refuses every call after a timeout. To
  end the worker is not enough. A test build without the refusal had 297
  timeouts. A late answer landed in the next call 80 times.
- A rollback needs no new memory now, so it can't fail for lack of it.
  Before, it did. The transaction stayed open and blocked the next pull.
- We rejected a fixed 1 MiB buffer. A browser with about 9,000 unsent
  changes could then never send them, because one call reads them all.
- We rejected fewer calls as the fix. One statement for many rows moves
  the limit and does not remove it. It would shorten the pull, though.
- When the SDK moves, keep the one buffer. Check first that the
  `expo-sqlite` worker still answers through `sendWorkerResult`.

## Amendment, 2026-12-28: a pull lands in the worker

The page asked the worker for each step of a pull and waited each time.
One page of 500 changes took about 12,000 calls. The screen stopped for
0.2 to 0.6 seconds a page on a quiet laptop. A busy one took twice that.
At 5000 tasks it came to 30 seconds or more.

- The page now hands the worker a whole page of changes in one message.
  The worker runs the same `applyPull` in one transaction. The cursor
  still commits with the changes it covers.
- The worker is ours now, `app/src/lib/task-db/worker.ts`. It uses the
  SQLite and the storage layer in `expo-sqlite`, so old and new builds
  open the same file. Each statement takes one call instead of three.
- Metro no longer swaps a file into `expo-sqlite`. The page's side of
  that package stays out of the web build.
- Fewer calls alone were not enough. A prototype cut them 19 times, and
  the page still stopped for up to 0.35 seconds. Writes to the browser's
  storage take most of the time, about 0.1 ms each. The page must not
  wait for them.
- We rejected smaller pages. The server gives a cursor for a whole page
  only, so part of a page has no cursor to commit.
- We rejected a second worker for pulls. Only one can hold the file.
- The clock lives in the database. The worker reads it, moves it and
  saves it with the pull. The page drops its copy when it hands over a
  pull. It reads the clock again afterwards.
- The page gives a pull 60 seconds, not 15. It keeps answering, so a
  slow disk costs the user nothing.
- The worker can stay busy for 30 ms after it answers a pull. The next
  statement would stop the page that long. The page first sends one
  empty query, and keeps answering while it waits for that.
- A browser lets a busy worker run for up to 2 seconds after its page has
  gone. A quick reload could then find the file held. The card would say
  that another tab has it, with no such tab. Each worker now holds a
  browser lock, and the next one waits up to 2.5 seconds for it. A real
  second tab gets that message 2.5 seconds later than before.
- The sync card reads nothing while a pull lands. A write made then waits
  for the pull. No screen writes tasks yet.
- Android calls SQLite directly, as before.
- When the SDK moves, run the unit tests of `open.web.ts`. They load the
  installed SQLite, so a changed export fails there.

## Amendment, 2026-12-28: a full disk rolls back

A browser throws when a write does not fit. The storage layer in
`expo-sqlite` lets that error jump out through SQLite's own code. SQLite
never cleaned up, so its transaction could stay open. Each later sync in
that tab then failed until a reload.

- `app/src/lib/task-db/browser-files.ts` extends that storage layer. It
  catches the error and returns `SQLITE_FULL`, or `SQLITE_IOERR` for any
  other. SQLite then rolls back by itself, as it does on the phone.
- We rejected a fresh worker after the error. It would hide the cause.
  The page would also need a new handle, a new clock and a wait for the
  files. The old one is sound once the error arrives as a code.
- The failure itself may not fit on the disk. The sync service then keeps
  it in memory until a sync succeeds or the database can take it. The
  database still owns it otherwise.
- That memory also keeps the wait between tries. Before, a sync that
  could not save its failure asked the server again at once, in a loop.
- A rollback also drops the clock in memory, on the phone too. It could
  otherwise run ahead of the one in the database.
- The web database empties its journal at each commit
  (`journal_mode=TRUNCATE`) and no longer deletes it. The shipped storage
  layer forgets a file's name before it writes that to the disk. When
  that write failed, SQLite saw no journal and did not roll back. The
  next start found the old journal and put old data over newer data.
- `browser-files.ts` claims none of the extra promises a storage layer
  can make to SQLite. The shipped one says that nobody can delete an open
  file. SQLite then keeps a journal that never opened, and each later
  write in that tab fails.
- Each start fills the set of six files up. The shipped layer only makes
  them when it finds none. A first start that failed after one file left
  the app unable to open for good.
- No newer `expo-sqlite` or `wa-sqlite` catches the error, as of today.
  Drop our file when one does.
