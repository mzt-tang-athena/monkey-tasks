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
- [ ] The app's start freeze has a named cause. Ten traced cold
      launches at `LAUNCH_LOAD=8` keep every input wait at 2500 ms or
      less. Or a fix names the main thread's work in the longest wait.
      It moves that work off the main thread or defers it. Ten new runs
      then show every wait under the bar.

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

athena's second round passed five of five under load, with no ANR.
That does not close the freeze. Nothing named its cause, so it can
come back.
"Ready" took 286 to 393 s a launch, against 144 s unloaded.

A launch now explains itself. It keeps `<run>/launch/` and prints a
report, pass or fail:

- Where the time went: boot, root, install, seed, start to first frame
  (`am start -W`), first frame to a row, picker, final checks.
- The load it ran under. `LAUNCH_LOAD=<n>` adds n busy loops from
  before the boot, so a run sets its load on purpose.
- How long the emulator's threads waited for a host CPU.
- With `LAUNCH_TRACE=1`, a Perfetto trace of the app start. The report
  reads the longest time an input event waited on the app's window.
  That wait is what the ANR measures. It splits the main thread's time
  in it into running, runnable, IO and sleeping, with the slices.

The deadline is 5000 ms. The bar is 2500 ms, half of it, because a
loaded athena can run slower than any test load.

Next: on athena, ten traced cold launches at `LAUNCH_LOAD=8` and five
at `LAUNCH_LOAD=12`. The reports name the longest stall with or without
an ANR.
