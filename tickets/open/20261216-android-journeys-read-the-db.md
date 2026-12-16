---
title: The Android journeys read the task database
created: 2026-12-16
priority: normal
assignee:
pr:
depends: []
---

## Spec

Seven Android journeys still tick or edit a task and then read
`Tasks/<name>.md` on the device. On the 1.6.0 epic a tick changes the
task's row, and the note stays the same. The release smoke reads rows
now (see `20261216-release-smoke-on-the-db`). These journeys need the
same move, one at a time, each proved on the emulator:

- `android-one-lane.sh`
- `android-list-swipe.sh`
- `android-today-tick.sh`
- `android-tick-fast-taps.sh`
- `android-quests.sh`
- `android-references.sh`
- `android-cold-start-vault-change.sh`

`android-reminder-actions.sh` reads rows already and is the model.
`$D note` in the skill's driver still serves Journal and Inbox notes.

## Acceptance

- [ ] Each journey reads the task row, not the task note.
- [ ] Each journey passes on the emulator against a 1.6.0 build.
- [ ] The skill's feature notes name the row, not the note.

## Outcome
(filled in before moving to done/)
