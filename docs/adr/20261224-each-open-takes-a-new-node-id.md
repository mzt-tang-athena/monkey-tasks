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

Today's build most likely keeps `tasks.db` out of an Android backup.
The `expo-secure-store` config plugin sets the backup rules. They
include shared preferences only, and Android then backs up nothing
else. `expo-sqlite` keeps the file under `files/SQLite`. That holds by
a plugin default, not by our choice, and no device has confirmed it.

## Decision

The app takes a new node id each time it opens the task database. The
id lives in that open's clock and nowhere else. A restored or copied
file then pulls with an id that has pushed nothing, so the pull leaves
nothing out. The fix holds whatever the backup rules say.

We rejected three options.

- Keep `tasks.db` out of the backup. The plugin's rules already do.
  That guards one way to copy the file, and the next way brings the
  fault back.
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
- The sync model's restore step must give the restored copy a new
  node. Its replay must open that copy through `clockOf`.
