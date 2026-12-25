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

- [ ] On Linux x86_64, `android-env.sh` yields the same values as
      before (diff under a faked `uname`).
- [ ] On the Mac, `make test-android-port` and `make test-android-apk`
      pass.
- [ ] On the Mac, `android-doctor.sh --host` passes on an arm64 SDK.
- [ ] On the Mac, `android-apk.sh` builds an arm64 release APK and
      `heavy-emulator.sh` runs a Journal journey on the arm64 emulator,
      with a screenshot.
- [ ] A deliberate break in the app makes that journey fail.
- [ ] The PR gives the time of a cold run and a warm run.
- [ ] The skill's Android section says how to set up a Mac.

## Outcome

(filled in before moving to done/)
