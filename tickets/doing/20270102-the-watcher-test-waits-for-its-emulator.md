---
title: The watcher test waits for its emulator
created: 2027-01-02
priority: high
assignee: work-laptop
pr:
depends: []
---

## Spec

The docs job failed on `main` in run 53148043817, at commit 484a0652.
The commit changed only a unit test. `test-android-idle-watch.sh`
waited 30 s for the idle watcher to stop a fake emulator:

- The watcher never logged `emulator stopped`.
- The failure message ran `tail -5` on two files. The `tail` of the
  runner refuses that, so the run lost the watcher's log.

The test forks the fake emulator and starts the watcher at once. The
watcher reads the command line of that process. Until the fork runs
`perl`, the command line is still the one of the test. The watcher then
takes the process for a stranger and ends.

Prove that cause, then fix it with no longer deadline, retry or sleep.
Find out whether `android-launch.sh` can start the real watcher in the
same window.

## Acceptance

- [ ] With the window held open, the old test fails and the new one passes
- [ ] 100 runs of the new test pass next to 10 busy loops
- [ ] A watcher that never stops the emulator still fails the test
- [ ] A watcher that ignores a running script still fails the test
- [ ] A watcher that goes on after the emulator died still fails the test
- [ ] A failure prints the whole log of the watcher on every `tail`
- [ ] The Outcome says whether the real launch has the window
- [ ] The Outcome lists the other places with the same pattern

## Outcome
