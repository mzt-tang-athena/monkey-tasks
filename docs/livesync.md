# How LiveSync treats a file the app wrote

These notes back ADR `20261210-how-the-app-writes-the-vault`. We read
Self-hosted LiveSync 1.0.54 and livesync-commonlib 0.9.1 on
2026-12-10. We did not test them on the phone. The phone's plugin
version and settings were out of reach.

Paths below are in `vrtmrz/obsidian-livesync` at tag 1.0.54. Paths
that start with commonlib are in `vrtmrz/livesync-commonlib` at tag
0.9.1, the version 1.0.54 pins.

## When LiveSync sees the write

- LiveSync watches files through Obsidian's vault events.
  `src/managers/ObsidianStorageEventManagerAdapter.ts`, `beginWatch`.
- Each Obsidian start scans the whole vault against the database,
  before replication starts. `src/modules/main/ModuleLiveSyncMain.ts`,
  `_onLiveSyncReady`, then commonlib `src/serviceFeatures/offlineScanner.ts`.
- A return from the background restarts replication. It does not
  scan the vault. `src/serviceFeatures/obsidianVisibilityLifecycle.ts`.
- On mobile, LiveSync stops when Obsidian leaves the screen.
  `keepReplicationActiveInBackground` is desktop only.
- Forum reports say Android Obsidian often misses a file another app
  changed, until a restart.
- A write from the app reaches LiveSync at the next Obsidian
  start, or a manual scan. Expect that, not a sync at write time.

## When two devices change one note

- The database keeps both versions as leaves of one history.
- LiveSync tries a three-way line merge from the nearest shared
  version. commonlib `src/managers/ConflictManager.ts`,
  `tryAutoMergeSensibly`.
- Changes on the same lines stop the merge. A dialog then asks the
  user. `src/modules/features/InteractiveConflictResolving/`
  `ConflictResolveModal.ts`.
- With `resolveConflictsByNewerFile` on, the newer file time wins
  instead, and the other version goes. Default off.
- With `writeDocumentsIfConflicted` on, the database's pick overwrites
  the file while a conflict waits. Default off.
- LiveSync makes no conflict copy of the file.

## Why a stale write wins

- LiveSync compares a file with the version it last wrote there.
  commonlib `src/serviceModules/ServiceFileHandlerBase/provenance.ts`,
  `classifyStorageContent`.
- A file that differs is an edit of that version. LiveSync saves it
  as the next version, with no conflict check. commonlib
  `src/serviceModules/ServiceFileHandlerBase/saving.ts`,
  `storeFileToDB`. It calls the database's `storeWithBaseRevision`
  with the revision LiveSync last wrote as the parent.
- Say LiveSync wrote a desktop change into the file. The app then
  writes text built from an older read. That text becomes the next
  version. The desktop change stays only in the history.
- Say the app writes first, before LiveSync learns of the desktop
  change. The two versions are then siblings. LiveSync merges them,
  or asks.
- An incoming change can meet a file that differs from LiveSync's
  last write. LiveSync then keeps the file, and stores the change as
  a branch. commonlib
  `src/serviceModules/ServiceFileHandlerBase/protection.ts`,
  `preserveUnsyncedStorageAsConflict`.

## File times

- LiveSync rounds file times to two seconds. commonlib
  `src/common/utils.ts`, `compareMTime`.
- It asks Obsidian to keep the source device's file time when it
  writes. We did not test whether Android honours that.
- A file time is not a version here. The app compares whole text.

## The server

- athena runs one CouchDB 3.5 container for LiveSync.
- The vault copy on athena comes from `livesync-cli`, a headless
  client. That folder has no Obsidian setup, so it holds no plugin
  settings.
- That client encrypts notes end to end. The phone most likely does
  too, because the two share one database.
