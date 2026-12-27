---
title: Two checks hold on a busy host
created: 2026-12-27
priority: high
assignee: work-laptop
pr: 391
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

- [x] The journal test passes 20 of 20 runs under a load where main
      fails, with the counts for both
- [x] A cleanup never kills another lane's emulator, and a test fails
      on main for it
- [x] A launch starts a watcher when the recorded pid is another
      process, and a test fails on main for it
- [x] No timeout, retry or skip changes

## Outcome

The journal test waited on itself. Its first role query is the slowest
step in the test. It ran while the page still read the note, and the
read cannot land while a query runs. That query took 0.4 to 1.9 s with
12 runs at a time. The wait around it ends after 1 s. A 1.1 s pause
added to the query alone fails main 20 of 20.

The wait was not for the app. The read finished about 2 ms after the
page opened, and the query held it back. The turn of the day takes 14 to
22 ms on a calm host. It took 49 to 585 ms with 12 runs at a time, when
every step slowed. These times come from jsdom on a laptop.

The test now starts on a page whose note is already read, and finds it
by label. The new day still reads from the vault. Seeding the note alone
was not enough. In 2 of 48 runs the whole test then ran past its 5 s
limit. The role query took over half of the test's CPU time. With both
changes the test passed 48 of 48. Main passed 41 of 48 in the same
batches.

`android-cleanup.sh` could kill another lane's emulator. It killed
whatever process now held its old watcher's pid. The cleanup and the
launch now read the process's command first. The emulator's own pid
already had that check.
