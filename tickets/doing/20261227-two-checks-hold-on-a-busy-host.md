---
title: Two checks hold on a busy host
created: 2026-12-27
priority: high
assignee: work-laptop
pr:
depends: []
---

## Spec

Two checks failed on PR 387, and neither failure came from its change.
A red gate holds every PR, and a rerun hides the cause.

1. `app/src/features/journal/journal-screen.test.tsx`, "keeps the field
   on the page as it moves to the new day". The Linux gate failed with
   `Unable to find role="button" and name "Tap to write"`. Under load it
   failed 2 of 12 runs on PR 387 and 1 of 12 on main. The wait ends
   after 1 second. Find what the second goes on. Say whether a user
   would see the same delay as the day turns. Do not raise the timeout.
   Look for the same wait in the tests beside it.
2. `test-android-cleanup.sh` failed once on the Mac with "cleanup did
   not delete monkey-tasks-verify-5584". PR 390 gives that test its own
   AVD name, so this ticket leaves the test alone.

Check that `android-cleanup.sh` cannot kill another lane's emulator.
It reads two pids from its state file. It checks the emulator's before
it kills. It kills the idle watcher's with no check. The file keeps that
pid after the watcher ends, and the host can give the number to any
other process. `android-launch.sh` trusts the same pid when it decides
that a watcher is up.

## Acceptance

- [ ] The journal test passes 20 of 20 runs under a load where main
      fails, with the counts for both
- [ ] A cleanup never kills another lane's emulator, and a test fails
      on main for it
- [ ] A launch starts a watcher when the recorded pid is another
      process, and a test fails on main for it
- [ ] No timeout, retry or skip changes

## Outcome

(filled in before moving to done/)
