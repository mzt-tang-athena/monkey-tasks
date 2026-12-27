---
title: A failed emulator step never reads as a pass
created: 2026-12-27
priority: normal
assignee: work-laptop
pr:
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

- [ ] A missing argument exits nonzero under `/bin/bash` 3.2 and bash 5.
- [ ] Every script in the folder with an `EXIT` trap got a check.
- [ ] A saved log lists the largest failed allocations first.
- [ ] A step that a signal kills saves a log and still dies of it.
- [ ] A test fails without the trace filter, and one without the
      launch's tolerance of a refused trace.
- [ ] A failed launch saves the adb command that failed and its error.
- [ ] The failed fresh-AVD launch has a shown cause, or an open ticket.

## Outcome

(filled in before moving to done/)
