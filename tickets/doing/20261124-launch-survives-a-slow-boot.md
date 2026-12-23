---
title: The emulator launch survives a slow boot
created: 2026-11-24
priority: normal
assignee: work-laptop
pr: 336
depends: []
---

## Spec

The smoke lane saw `android-launch.sh` stop twice on 2026-11-24 under
load:

- It stopped at `adb root` on a fresh boot, before the device was ready
  for it.
- It stopped behind a System UI "isn't responding" dialog that it does
  not dismiss.

Each stop cost a full rerun of a heavy job.

The script already hides error dialogs (`hide_error_dialogs 1`), but
only after `adb root`, so the setting comes too late for the first
stop. Move it rather than add a second one.

- Wait for the device to accept `adb root`, with a bound, before the
  call.
- Find a System UI ANR dialog on screen and choose Wait, then go on.
- Print a line for each, so a log shows when it happened.

## Acceptance

- [ ] A run under load passes the `adb root` step every time.
- [x] A planted ANR dialog gets dismissed.
- [x] The launch goes on after the dismissal.
- [x] Neither wait raises an existing timeout.

## Outcome

In PR #336, still a draft. The first box needs a real emulator under
load on athena.

Launch hides error dialogs right after `boot_completed`, before
`adb root`. It retries that setting within the 600 s boot deadline.
`become_root` asks `adb root` until `id -u` prints 0, within one
`ANDROID_VERIFY_WAIT`. It asks only while the device is online, so the
adbd restart is no refusal. It prints a line for the first refusal and
one for the accept. The old unbounded `until booted` after root is now
inside that bound. The row wait peeks, and peek chooses Wait on an ANR
dialog. Drive prints `chose Wait on '<title>'` each time.

`test-android-launch.sh` runs launch against a stub SDK, from `make ci`.
It skips off Linux. On Linux it proves four cases:

- Two root refusals, a refused setting, and the adbd restart: launch.
- A device that never takes root: a stop within the bound.
- A planted System UI ANR dialog: Wait, then a task row.
- An app ANR as it starts: a stop at once, with its main thread.

Before the fix, the first case stopped at line 100, as the smoke lane
did. The ANR case hit its 30 s timeout. No timeout moved. The device,
boot, row and final waits stay at 180, 600, 240 and 90 s.

athena's proof on 2026-12-22 passed the unit tests and the planted
System UI ANR. Under 8 busy CPUs, run 1 launched. Run 2 passed
`adb root` and the install. Then the app itself stopped responding
as it started, and Android closed it. The log said only
`Waited 5020ms for FocusEvent`. It holds no stack, so nothing names
what held the app's main thread.

Launch now watches for an ANR of the app while it waits for rows. On
one it stops at once and prints the main thread from the device's
ANR trace. It keeps the trace, the log and the load in the run.

Next: on athena, five cold launches under load again. A run that
stops prints the stack that names the cause.
