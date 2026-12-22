# Roadmap

The themes monkey-tasks works toward. The order of work lives in each
ticket's `depends`. Shipped work lives in `tickets/done/` and in
`CHANGELOG.md`.

## Tasks live in SQLite

Tasks, lists and deeds move into SQLite on the phone, synced to athena
(ADR `20261214-tasks-live-in-sqlite`). Journal and Inbox stay markdown,
and Obsidian gets a read-only copy. The app already opens the database
and syncs it, and the browser build runs on it. Next the screens read
it, then the writes move onto it:

- `20261214-tasks-read-from-the-db`, then `20261214-task-writes-on-the-db`
- `20261214-presses-and-alarms-on-the-db`
- `20261214-repeats-on-the-db`
- `20261214-deeds-into-the-db`
- `20261214-retire-the-task-vault-path`, last
- `20261214-obsidian-plugin-for-tasks`, after the deeds move

## Sync and lag fixes

A review of 54 past sync and lag bugs found few from racing writes.
Most came from data with more than one owner, saves that changed
untouched bytes, and tests that wait on time. The fixes, in order:

- `20261221-sync-client-survives-a-bad-change`, after contracts
  `20261221-sync-survives-a-bad-change`
- `20261221-synced-rows-reach-the-screen`, after the db read
- `20261221-folder-create-checks-its-name`
- `20261221-simulated-vault-with-outside-writers`
- `20261221-journal-blocks-get-a-stable-address`
- `20261221-one-note-edit-primitive`, after the two above
- `20261221-journal-page-owns-its-draft`, after the edit
- `20261221-note-round-trip-keeps-bytes`
- `20261221-e2e-waits-on-events`
- `20261221-measure-livesync-and-tap-latency`, on athena

## Deeds over time

Deeds are tasks with a status, and the Board groups them. Next the
app shows how a deed moved over time
(`20261124-deed-progress-over-time`).

## Proof on the phone

Some shipped work still needs a pass on the real phone:

- Reminder weight (`20261111-alert-weight-device-check`).
- The task editor's keyboard insets and Android back.
- TalkBack on the four tabs and the note composer.

## More of the phone

Home screen widgets for the calendar and the lists (`0039`). Rename and
delete from the list menu (`0065`).

## Calendar

A design session decides what the calendar becomes
(`20261217-calendar-design-session`). Ideas: a pull-only read of Google
Calendar, and email and calendar integrations.

## Ideas for later

- Location triggers.
- Capture through MCP on athena, and lines the parser cannot read sent
  to athena agents.
- An ntfy fallback.
- The athena operational dashboard as an app surface.
