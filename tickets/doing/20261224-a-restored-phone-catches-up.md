---
title: A restored phone catches up on its own edits
created: 2026-12-24
priority: high
assignee: work-laptop
pr:
depends: []
---

## Spec

Found by the sync model, check
`finding-restored-phone-never-catches-up` in
`.claude/skills/check-sync-model`.

A phone that restores `tasks.db` from a backup never sees the edits
it pushed after that backup. TLC's path:

1. The phone backs up `tasks.db`.
2. You edit a task on the phone. The phone pushes it.
3. The phone restores the backup, on a new phone or a reinstall.
4. The phone pulls. The server leaves out every change from the
   phone's own node, so the edit from step 2 never comes back.
5. The desk and the server show the edit. The phone never does,
   until someone edits that cell again.

The cause is the node id. `ensureNodeId` in
`app/src/lib/task-db/node-id.ts` keeps it in the database's `meta`
table, so a restore brings it back. `centralChangesSince` in the
contracts sync core skips changes `WHERE node<>?`. The restored cursor
is older than those changes, yet the filter still drops them.

Android Auto Backup is on by default in an Expo build, and
`app.json` does not turn it off. `expo-secure-store` excludes only
its own keys. A phone move then most likely restores `tasks.db`.
Check this on a device before you pick the fix.

Fix options, for an ADR:

- Exclude `tasks.db` from Android backup. A new phone then pulls
  everything with a fresh node.
- Keep the node id outside the backup. A restored database then
  gets a new node and pulls its old node's changes.
- Pull with no node filter once the app sees a restore.

The replay `finding-restored-phone-never-catches-up` in
`.claude/skills/check-sync-model/replays` shows it on the real
client.

## Acceptance

- [ ] An ADR records the fix and why.
- [ ] A phone restored from a backup shows its own later edits.
- [ ] The replay and the model check pass, with their expectations
  flipped to `pass`.

## Outcome
