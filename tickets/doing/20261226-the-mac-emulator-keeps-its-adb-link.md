---
title: The Mac emulator keeps its adb link
created: 2026-12-26
priority: normal
assignee: work-laptop
pr:
depends: []
---

## Spec

PR 379 added the Mac emulator lane. On a fresh arm64 API 35 AVD,
about 3 in 10 Journal journeys fail mid-journey with
`adb: device offline`. The guest adbd logs
`host-NN: connection terminated: write failed`, and adb reconnects
about 0.4 s later, but the command in flight fails. It happened at
host load 10 and at 40, so load is not the cause.

Find the first place the link goes wrong and fix it there, in the
verify scripts. A retry or a reconnect loop hides the drop, so it does
not count as a fix.

Hypotheses to test, none assumed:

- Two or more emulators or adb servers fight over the adb server on
  5037. Or another lane's `adb kill-server` kills it.
- The emulator's adb transport, `-no-snapshot` or quickboot.
- A fresh AVD's first-boot services restart adbd.
- macOS App Nap or power management throttles qemu.

## Acceptance

- [ ] A repro on a fresh AVD hits the drop often, and logs adb
      server, emulator and guest events with timestamps.
- [ ] The PR matches every drop in the repro to its cause, and
      explains the drop rate.
- [ ] The fix is in the scripts at the cause, with no retry or
      reconnect loop.
- [ ] The repro's drop rate before and after, under the same
      conditions.
- [ ] N fresh-AVD Journal journeys on the Mac, all with no drop.
- [ ] Linux behaviour stays the same: `linux-env-diff.sh` matches,
      and the Linux gate passes.

## Outcome

(filled in before moving to done/)
