# Roadmap

The themes monkey-tasks works toward. The order of work lives in each
ticket's `depends`. Shipped work lives in `tickets/done/` and in
`CHANGELOG.md`.

## Tasks live in SQLite

Tasks, lists and deeds move into SQLite on the phone, synced to athena
(ADR `20261214-tasks-live-in-sqlite`). Journal and Inbox stay markdown,
and Obsidian gets a read-only copy. The app already opens the database
and syncs it, and the browser build runs on it. Next the screens read
it (`20261214-tasks-read-from-the-db`). Then the writes, the reminder
presses, the repeats and the deeds move onto it. An Obsidian plugin
for tasks and deeds follows the deeds move. The task code that wrote
notes retires last (`20261214-retire-the-task-vault-path`).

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

## No flaky tests

A flaky test is a bug. Each fix reproduces the failure on demand
first, then removes the cause, with no retry, raised timeout or fixed
wait. The fixes, by impact:

- `20261126-pager-setup-hang` and
  `20261210-reorder-sort-press-flake`, one main-thread stall
- `20261222-pager-origin-layout-flake`
- `20261223-page-queries-find-the-live-copy`, after the pager fix
- `20261223-sort-default-row-after-reload`, after the pager fix
- `20261223-a-row-keeps-its-node-while-it-scrolls`
- `20261223-sheet-drag-waits-on-the-sheet-at-rest`
- `20261221-e2e-waits-on-events`, listed under sync and lag too
- `20261223-axe-palette-specs-fit-the-default-timeout`
- `20261223-sync-card-reads-under-load`
- `20261223-writer-lint-test-holds-under-load`
- `20261223-unit-tests-drive-time`
- `20261223-ci-takes-the-cached-vale-install`, after
  project-template `20261223-ci-installs-vale-from-the-cache`

## One verification tool

Agents prove a change in any home app with one shared package, `verify`.
The
[verify design](https://github.com/mzt-tang-athena/verify/blob/main/docs/reference/design.md)
holds the whole migration. This app keeps its adapter, journeys and
feature map, and hands the launch, drive and evidence code to verify. The
order, with the Node 26 move first:

- `20261224-web-lane-on-verify`
- `20261221-e2e-waits-on-events`, whose web journey half comes next
- `20261224-gate-takes-the-template-heavy-lock`, after project-template
  `20261224-heavy-lock-in-the-template`, a proposal until the operator
  decides
- `20261224-android-lane-on-verify`
- `20261224-android-journeys-in-typescript`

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
