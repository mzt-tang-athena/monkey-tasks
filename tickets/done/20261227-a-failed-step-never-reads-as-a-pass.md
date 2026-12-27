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

- [x] A missing argument exits nonzero under `/bin/bash` 3.2 and bash 5.
- [x] Every script in the folder with an `EXIT` trap got a check.
- [x] A saved log lists the largest failed allocations first.
- [x] A step that a signal kills saves a log and still dies of it.
- [x] A test fails without the trace filter, and one without the
      launch's tolerance of a refused trace.
- [x] A failed launch saves the adb command that failed and its error.
- [x] The failed fresh-AVD launch has a shown cause, or an open ticket.

## Outcome

Each drive step and each launch now runs as a child process with no
`EXIT` trap. The parent waits, saves the log and passes the status on.
That keeps the status on bash 3.2 and 5.3. A signal also ends the step
at once. A trap in the step itself would wait for a hung `adb`.

`android-apk.sh` had the same trap. Its lock line needs bash 4, and
under 3.2 it exited 0 with no APK. It exits 1 now. The release smoke
and `heavy.sh` keep their failures. The `test-*.sh` files share the
trap, but the Makefile runs them with the `bash` on the `PATH`.

On a real guest under memory pressure, 17,691 allocations failed. The
saved log led with the 20 that were larger than one page.

The failed fresh launch has no shown cause. It never reached its
install. `20261227-a-fresh-launch-stops-before-its-install` has the
timing, and a failed launch now saves the error.

The cleanup test failed when another lane ran a stub emulator under the
default AVD name. It names its own AVD now.
