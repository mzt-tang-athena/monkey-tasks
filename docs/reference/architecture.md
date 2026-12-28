# Architecture

The stack, the vault folders, the write model, the reminders, the task
database and its sync. The code layout is in [the layout page](layout.md).

## Stack

The app is Expo SDK 58 with React Native 0.88 and expo-router, in
TypeScript (ADR 0001). The app reads and writes the vault folder over
Android SAF with `expo-file-system/legacy` (ADR 0002). Every call goes
through one vault adapter port (ADR 0037). The app works offline and
needs no backend (ADR 0003). Its 2026-12-14 amendment adds one small
sync server on athena, and a dead athena only delays the sync.
Notifications fire on the device with `expo-notifications` (ADR 0004).
Capture parses natural-language dates with chrono-node. The app stores recurrence
as a bare RRULE value and expands it with `rrule`. A monthly task due after
the 28th gets a month-end rule. That rule gives it a due date in every
month (ADR 0042).

## Vault folders

The app reads its work notes from `Dock/` and from the old folders.
The [vault check guide](../guides/check-the-vault.md) names them. A
task counts as done once it carries a `completed` date. Its reminders are
a list. The vault serves more than tasks. The journal writes lines
in `Journal/Daily/YYYY-MM-DD.md`, the reference picker reads
`References/`, and the Inbox Notes tab reads `Inbox/`.

## Writes

We decided the write model (ADR `20261210-how-the-app-writes-the-vault`).
Every note write runs in one lane. Each patch reads, checks and
retries. The app keeps each reminder press in a file until it lands.
The vault queue stays. [The write paths](write-paths.md) map every
write. [The LiveSync notes](livesync.md) say how Obsidian's sync
plugin treats a file the app wrote.

## Reminders

The store rebuilds the alarm list after every successful vault read. A
capture, a tick, or a drag leaves the schedule matching the vault.
Ticking a recurring task completes the occurrence. It creates the next
one as its own note (ADR 0027). A reminder is one normal notification
that rings once, with Done, Snooze and Didn't do. A task with
`alert weight: harsh` is an alarm: it sounds a bundled tone on the
alarm stream and breaks Do Not Disturb. Neither repeats, and a swipe
clears either (ADR 20261111-reminder-weight, amendment 2026-11-26).

## Task database

Tasks, lists and deeds move to SQLite on the phone, synced to athena
(ADR `20261214-tasks-live-in-sqlite`). Journal and Inbox stay
markdown. Obsidian gets a read-only copy. The spike report is
[in the history](../history/spike-tasks-in-sqlite.md), and its
throwaway code is in `spike/`.

The app opens the database with `expo-sqlite`, pinned to exactly
58.0.13. Version 58.0.19 breaks: its prebuilt library calls a runtime
that `expo-modules-core` here does not load. `npx expo install --fix`
would move the pin to it. Keep the pin until the Expo SDK moves. The
driver and repository live in `app/src/lib/task-db/` and
`app/src/stores/tasks/`.
No screen reads it yet. The browser build runs the same driver in our
own worker, `app/src/lib/task-db/worker.ts`. It loads the SQLite
WebAssembly and the storage layer that `expo-sqlite` ships. It needs a
secure, cross-origin isolated page.

A pull lands inside the worker, so the page answers meanwhile. Each page
of changes is one message and one transaction. The page gives it 60
seconds. For any other statement the page stops and waits, for up to 15
seconds. After one timeout it ends the worker, and each later call fails
at once. The ADR's amendments of 2026-12-28 say why.

`browser-files.ts` turns a browser's storage error into the code SQLite
expects. A full disk then rolls back cleanly, and the next sync works in
the same tab. The sync card says that the storage is full. The web
database empties its journal at each commit instead of deleting it. The
ADR says why.

Every answer to such a statement comes back in one shared buffer. It
starts at 1 MiB and grows up to 64 MiB. A longer answer is an error,
never a cut one. A build with `EXPO_PUBLIC_TASK_DB_PROBE=1` logs open and
read times for the cold-start script.

## Sync

The sync client is in `app/src/lib/sync/` (ADR `20261215-app-sync-client`).
It pushes two seconds after a write and pulls when the app opens or
returns to the front. A press in a headless task pushes once, then ends.
A failure backs off from 5 seconds to 2 minutes. Settings has a Sync
section with the server, the token and the status. The token lives in
the Android keystore, never in the repo. The driver tells a listener
after each commit, so a later writer needs no call of its own.
The browser keeps the token in local storage. Athena serves the
web build over https on the tasks server. One origin carries the
page and the sync calls. Publish a build with `expo export`, with no
test hooks, as `docs/tasks-server.md` in athena-infra says.
`EXPO_PUBLIC_SYNC_PROBE=1` adds a probe row to Settings, and a headless
press writes it. Only the verify journeys use it. Run the server on
another port to prove a change, never against athena's live database.

TLA+ models of the sync, the note writes and LiveSync live in the
`check-sync-model` skill. `make check-sync-model` runs them in CI.
Run the skill's deep check on any change to the sync code.
