---
title: The watcher test waits for its emulator
created: 2027-01-02
priority: high
assignee: work-laptop
pr: 428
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

- [x] With the window held open, the old test fails and the new one passes
- [x] 100 runs of the new test pass next to 10 busy loops
- [x] A watcher that never stops the emulator still fails the test
- [x] A watcher that ignores a running script still fails the test
- [x] A watcher that goes on after the emulator died still fails the test
- [x] A failure prints the whole log of the watcher on every `tail`
- [x] The Outcome says whether the real launch has the window
- [x] The Outcome lists the other places with the same pattern

## Outcome

**Cause.** The suspicion holds. The test forked its fake emulator and
started the watcher at once. When the watcher looked before the fork
ran `perl`, it read the command line of the test. It took the process
for a stranger, logged `done` and ended. Nothing then stopped the
emulator.

With the fork held back for 1 s, the old test fails with the message
of the CI run. The log then holds two lines: `watching pid` and `done`.
Without the hold, a laptop needs 0.1 to 0.3 s for the watcher to look.
The CI run kept no log, so its cause is an inference from that match.
Load alone did not bring the failure back. The old test passed 120 of
120 runs next to 10 busy loops, and so did the new one.

`script_running`, which PR 415 changed, is not the cause. The watcher
calls it only after it knows the emulator. A wrong answer there logs
`keeping the emulator`, and the next look asks again.

**Fix.** `stand-in.sh` holds `stand_in`. It starts a fake process that
writes a line to a pipe once `perl` runs, and it returns on that line.
The idle watcher test starts its emulator and its running script this
way. No deadline, retry or sleep changed. A failure now prints the
whole log and the errors of the watcher with `cat`.

**The same cause in two more tests.** Both pass with `stand_in` while
the fork waits:

- `test-android-cleanup.sh` let cleanup delete an AVD in use.
- `test-android-launch-ready.sh` said that cleanup left its watcher.

The launch test also had a fake `adb` that showed a device before the
emulator ran. A slow fork then ended the first watcher, and the second
launch failed. The fake device now comes up after its emulator.

**The real launch has no such window.** `android-launch.sh` refuses a
port that already has a device. It starts the watcher only after `adb`
shows a device there and the device says it booted. Only the running
emulator can do that, so its command line is in place by then. With the
emulator held back for 5 s, the launch test passes.

**What stays.** These places start something and go on after a pause:

- `test-heavy.sh` waits 0.2 s for a process to open the lock file.
- The cleanup and launch tests wait 2 s, then check that a run waits.
- `android-drive.sh` waits 1 s for `screenrecord`, in two steps.
- `android-tick-fast-taps.sh` waits 1 s for `screenrecord`.
- `android-coldstart.sh` goes on after 10 s without `perfetto`.

The first two can pass without testing anything, but cannot fail a good
change. The others need a phone.

No other script gives `tail -N` or `head -N` more than one file.

Two gaps are older than this ticket and stay open:

- A launch that gives up before the boot leaves its emulator running
  with no watcher. `android-cleanup.sh` stops it.
- The idle watcher test passes when the watcher logs a stop that it
  never made.
