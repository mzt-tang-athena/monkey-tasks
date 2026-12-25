---
title: The Mac emulator keeps its adb link
created: 2026-12-26
priority: normal
assignee: work-laptop
pr: 383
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

### What 2026-12-26 measured

PR 383 has the runs. The cause is still open, and no script changed.

- The drop is rare now. Overnight, 5 of 12 fresh-AVD journeys
  dropped. From 02:00 to 04:00, 1 of 27 dropped, with the same
  scripts and APK. Something on the host that varies by hour drives
  the rate.
- Each of the 6 drops came in the Journal journey's first two
  keyboard steps, 19 to 73 s in.
- Both ends lose the link in the same instant. The guest adbd logs
  `write failed` on the adb server's transport. The adb server logs
  `read failed`. The emulator sits between them, so it closed both
  sides, or something cut its host socket. Its liveness stream and
  adbd stayed up.

Ruled out, with the run that shows it:

- No `adb kill-server`: one adb server pid lived through all 6.
- The adb server saw no second emulator at any drop.
- Extra connections to the emulator's adb port do not drop the link.
- Host load: drops came at load 6 to 100, and runs at load 40 did
  not drop.
- Guest CPU stress with heavy adb traffic: 0 drops in 8 minutes.
- adb rides vsock, not the guest network, so guest Wi-Fi is out.
- adbd kept its pid, and qemu ran at normal priority on AC power.

Next: run the journeys in the evening, when the drop is common. Turn
on the guest's `vsock` trace events for all ops but RW. The trace shows
which side sends the first shutdown or reset. PR 383's evidence
comment has the harness.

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
