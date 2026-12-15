---
title: Verify journeys keep the emulator alive while they wait
created: 2026-12-15
priority: normal
assignee:
pr:
depends: []
---

## Spec
The verify skill stops its emulator after `ANDROID_VERIFY_IDLE` seconds
(300) with no use. A journey whose wait loop never calls
`android-drive.sh` counts as idle. The watcher stops its emulator
under it.

- List the journeys with a wait loop that never calls the driver.
- Make each loop call the driver, or call one touch command.
- Add a lint to the skill that finds a wait loop with no driver call.

## Acceptance
- [ ] No journey loop waits more than 60 s without a driver call
- [ ] A lint names a loop that breaks the rule

## Outcome
(filled in before moving to done/)
