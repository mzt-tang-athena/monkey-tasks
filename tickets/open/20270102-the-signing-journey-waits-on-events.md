---
title: The signing journey waits on events
created: 2027-01-02
priority: low
assignee:
pr:
depends: []
---

## Spec

This code is in PR 426, which is not merged.

`.claude/skills/verify-monkey-tasks/journeys/android-signing-key.sh` waits
with fixed `sleep` calls of 1 to 15 s. Two checks for unsent files sleep
3 s and then read once. The check that a start opens no sheet does the
same. A slow machine can read too soon. A fast one wastes the time.

Wait for the thing each step needs, with a limit. `within` in
`android-reminder-opens-its-task.sh` does that.

## Acceptance

- [ ] No step depends on a fixed sleep for its result
- [ ] Each wait has a limit, and says what it waited for
- [ ] The journey passes on the emulator
- [ ] A check that something stays absent says how long it watched

## Outcome

(filled in before moving to done/)
