---
title: A launch that gives up leaves a watcher
created: 2027-01-02
priority: normal
assignee:
pr:
depends: []
---

## Spec

`android-launch.sh` in `.claude/skills/verify-monkey-tasks/scripts/` calls
`start_idle_watch` only after the emulator has booted. It can exit before
that: no device after `ANDROID_VERIFY_WAIT`, or no boot after 600 s. The
emulator then keeps running with no watcher, and holds its memory until
someone runs `android-cleanup.sh`.

Reproduction: run a launch with `ANDROID_VERIFY_WAIT=1`, then look for the
emulator and its watcher.

The watcher matches the emulator by its command line, so start it once
that line is the emulator's own. See PR 428.

## Acceptance

- [ ] A launch that fails before the boot leaves no emulator without a
      watcher, or stops the emulator itself
- [ ] A launch that reuses an emulator keeps its one watcher
- [ ] `test-android-launch-ready.sh` fails on main

## Outcome

(filled in before moving to done/)
