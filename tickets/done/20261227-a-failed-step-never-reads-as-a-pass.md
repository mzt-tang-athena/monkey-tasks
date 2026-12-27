---
title: A failed emulator step never reads as a pass
created: 2026-12-27
priority: normal
assignee: work-laptop
pr: 390
depends: []
---

## Spec

The review of PR 383 left four points on the emulator scripts.

- macOS ships `/bin/bash` 3.2. There, an `EXIT` trap can read `$?` as
  0. A missing argument or an unset variable does it. `android-drive.sh
  bounds` with no handle then exits 0. `type`, `record` and
  `android-launch.sh` share the trap.
- A saved adb log keeps the last 200 failed allocations. Under heavy
  memory pressure those are all small ones. The 128 KB one that drops
  the adb link gets pushed out.
- No test fails when the allocation trace loses its `pfn` filter. None
  fails when launch stops on an image that refuses the trace. A step
  that a signal kills saves no log.
- One launch in seven on a fresh AVD failed seconds after boot, with
  the app not installed. The run kept no error line.

Fix the exit status on both bash versions. Check the other scripts in
the folder for the same trap.

## Acceptance

- [x] A missing or empty argument exits nonzero under `/bin/bash` 3.2
      and bash 5.
- [x] Every script in the folder with an `EXIT` trap got a check.
- [x] A saved log lists the largest failed allocations first.
- [x] A saved log holds only the failed step's host adb lines.
- [x] A step that a signal kills still dies of it. It saves no log, by
      choice.
- [x] A test fails without the trace filter, and one without the
      launch's tolerance of a refused trace.
- [x] A launch that one of its own adb commands stops keeps that
      command and its error. The wait for the device counts.
- [x] The failed fresh-AVD launch has a shown cause, or an open ticket.

## Outcome

`android-env.sh` now refuses a bash older than 5. Version 5.3 gives an
`EXIT` trap the true status, so the traps stay as they were. One guard
covers each script that sources the file, `android-apk.sh` included.

Three behaviours decided it. The exit status is true. No second process
can outlive the script and its lock. An ordinary failure saves a log.

Two earlier designs also saved a log when a signal ended a step. A trap
for signals waited for a hung `adb`. A parent and child freed the lock
under a launch when `KILL` hit the parent. This one drops that log.

A signal to the outer `flock` still frees the lock while the launch
runs on. A signal to the script alone can leave a hung `adb` behind.
Both were so before this ticket.

`android-apk.sh` also printed its usage and exited 0 with no argument
or an empty one. It exits 1 now. The release smoke and `heavy.sh` do
not source the file, and they keep their failures. The `test-*.sh`
files share the trap, but the Makefile runs them with the `bash` on the
`PATH`.

On a real guest under memory pressure, 17,691 allocations failed. The
saved log led with the 20 that were larger than one page.

The failed fresh launch has no shown cause. It never reached its
install. `20261227-a-fresh-launch-stops-before-its-install` has the
timing, and a launch now keeps its own last adb command and error.

The cleanup test failed when another lane ran a stub emulator under the
default AVD name. It names its own AVD now.
