# Each open of the task database takes a new node id

- **Status:** accepted
- **Date:** 2026-12-24
- **Amends:** 20261215-app-sync-client

## Context

A pull leaves out the client's own changes. The server matches them
by node id. The app kept that id in the database's `meta` table, so
the id came back with every copy of the file.

The sync model found the fault, in check
`finding-restored-phone-never-catches-up`. A phone backs up
`tasks.db`, pushes an edit, then restores the backup. Its rows and
cursor go back to the backup, but its node id stays. The server still
leaves out the edit that id pushed, so the phone never gets it back.

The same reuse can repeat a stamp. The restored clock starts from the
backup's last stamp. Two changes with one stamp count as one change.
The server would keep the first value and drop the second.

Android Auto Backup is on, since `allowBackup` is true. The backup
rules decide whether it carries `tasks.db`, which `expo-sqlite` keeps
under `files/SQLite`. `expo config --type introspect` shows the
`expo-secure-store` plugin's rules, which include shared preferences
only. A check on athena found no exclusions. No device restore has
settled it yet.

## Decision

The app takes a new node id each time it opens the task database. The
id lives in that open's clock and nowhere else. A restored or copied
file then pulls with an id that has pushed nothing, so the pull leaves
nothing out. The fix holds whatever the backup rules say.

We rejected three options.

- Keep `tasks.db` out of the backup. That guards one way to copy the
  file, and the next way brings the fault back. It also loses the
  tasks of a phone that never synced.
- Keep the id in the keystore, out of the backup, and check it against
  the database. That needs a store per platform. It still misses a
  copy put back on the same install.
- Pull with no node filter after a restore. The app cannot see a
  restore without state outside the file. It also needs a server
  change.

## Consequences

- A pull after a restart can bring back the last open's pushes that
  it never pulled. A headless press's push is one. The stamp rule
  skips a change the cell already holds. They cost one download.
- A node id names one run of the app, not one phone. Its prefix still
  says `phone` or `web`. Nothing reads the id for more than that.
- The central feed holds many node ids. The server keeps no state per
  node.
- A database from an older build keeps an unused `node` row in `meta`.
- The sync model gives each open a new `gen`, and its replay opens
  the restored copy through `clockOf`. `mutant-node-kept-on-open`
  keeps the old node id and fails `ReplicasConverge`.
