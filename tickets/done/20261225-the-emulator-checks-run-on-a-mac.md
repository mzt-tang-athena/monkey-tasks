---
title: The emulator checks run on a Mac
created: 2026-12-25
priority: normal
assignee: work-laptop
pr: 379
depends: []
---

## Spec

The laptop's review lane should run the Android emulator checks before
a merge, on a native arm64 emulator. The operator approved this on
2026-12-25. Today the verify scripts in
`.claude/skills/verify-monkey-tasks/scripts/` assume Linux x86_64 with
KVM: the `x86_64` system image, `ARCHS=x86_64`, the
`qemu/linux-x86_64` path, `/proc`, `setsid`, `lslocks` and
`systemd-run`.

Make the scripts host-aware in one place:

- One host table reads `uname -s` and `uname -m`. It picks the system
  image ABI, the build's `ARCHS`, the accelerator and the emulator
  binary. `android-env.sh` reads it. An unknown host stops with the
  reason.
- The same table holds the process, memory, file time and clock
  helpers. No script reads `/proc` itself.
- `android-doctor.sh` checks Hypervisor.framework on macOS
  (`emulator -accel-check`) and KVM on Linux.
- `heavy.sh` and `heavy-emulator.sh` keep `systemd-run` on Linux. On
  macOS the job runs under a plain `flock` on the same lock file.
- `lock-holder.sh` finds a lock holder in the caller's tree on macOS
  too, so a wrapped job still runs in place.
- Linux x86_64 behaviour stays the same: athena and CI still use it.
  `test-heavy.sh` keeps every line.

## Acceptance

- [x] On Linux x86_64, `android-env.sh` yields the same values as
      before (diff under a faked `uname`).
- [x] On the Mac, `make test-android-port` and `make test-android-apk`
      pass.
- [x] On the Mac, `android-doctor.sh --host` passes on an arm64 SDK.
- [x] On the Mac, `android-apk.sh` builds an arm64 release APK and
      `heavy-emulator.sh` runs a Journal journey on the arm64 emulator,
      with a screenshot.
- [x] A deliberate break in the app makes that journey fail.
- [x] The PR gives the time of a cold run and a warm run.
- [x] The skill's Android section says how to set up a Mac.

## Outcome

Done in PR 379. `android-host.sh` is the one host table. Linux x86_64
keeps every value and command it had. macOS arm64 gets the arm64-v8a
image, Hypervisor.Framework, `ps`, `vm_stat`, `date -r` and a perl
`setsid`. `heavy.sh` runs a Mac job under a plain `flock` on
the same lock file, with no memory cap.

Two Mac facts surfaced on the emulator:

- The arm64 AVD lacks a hardware keyboard. The launch monkey then
  exits 251, so `HOST_AVD_PROPS` sets `hw.keyboard=yes`.
- With GNU `stat` first on PATH, `stat -f` broke the idle watcher.
  `date -r` works with either.

The Journal journey passed on the arm64 emulator, cold and warm. It
failed against a build whose journal save writes nothing.
`test-heavy` still needs Linux, as on main.

The laptop review asked for four more fixes, all in the same PR:

- The stub tests pin a Linux x86_64 `uname`, so the gate passes on
  an aarch64 Linux VM.
- On a Mac, only a `flock(1)` ancestor counts as a lock holder.
- Launch and cleanup take the emulator lock. `--delete-avd` keeps
  an AVD that a running emulator uses.
- On a Mac, launch waits for host room before the boot. Every launch
  ends only when the device is online and booted.
- A fresh AVD still drops its adb link a minute or more after boot,
  at host load 10 too. The cause is open, so it needs a ticket.
