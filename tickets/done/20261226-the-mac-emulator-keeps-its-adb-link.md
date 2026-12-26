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

PR 383 has the runs. These left the cause open. The Outcome has it.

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

- [x] A repro on a fresh AVD hits the drop often, and logs adb
      server, emulator and guest events with timestamps.
- [ ] The PR matches every drop in the repro to its cause, and
      explains the drop rate. The PR matches every drop that has a
      trace. Why the rate moves with the hour is not proved.
- [x] The fix is in the scripts at the cause, with no retry or
      reconnect loop.
- [x] The repro's drop rate before and after, under the same
      conditions.
- [x] N fresh-AVD Journal journeys on the Mac, all with no drop.
- [x] Linux behaviour stays the same: `linux-env-diff.sh` matches,
      and the Linux gate passes.

## Outcome

The guest was too small. adb rides a virtio socket on the arm64
image. The guest kernel sends each 64 KB of it from one unbroken
128 KB block of memory. When no such block is free, the send returns
`ENOMEM`. adbd logs `write failed` and shuts the stream. Then the
emulator closes the adb server's socket.

`-memory 2048` is 2560 MB in practice, because the emulator raises
it. A Mac guest now gets 4096 MB. Linux still asks for 2048 MB. A
launch or step that fails now saves the adb logs and the guest's failed
allocations in the run folder.

Fresh AVDs, same APK, same scripts. The pressure is a 600 MB
allocation loop inside the guest.

| Guest asked for | Run | Result |
| --- | --- | --- |
| 2048 MB | 4 journeys under pressure | 3 dropped |
| 4096 MB | 4 journeys under pressure | 0 dropped |
| 4096 MB | 4 plain journeys | 0 dropped |
| 2048 MB | 3,123 adb commands under pressure | 14 drops |
| 4096 MB | 3,543 adb commands under pressure | 0 drops |

These 2048 MB runs dropped 18 times, and every drop has a kernel
trace. Each time the guest sends the first shutdown. In guest time,
it follows a failed 128 KB allocation by 0.1 to 31 ms.

The limits of that proof:

- No drop without added memory pressure has a kernel trace. Those
  drops share the log lines and the failing step. We infer the cause
  there.
- Four runs sampled a 2048 MB guest without added pressure. Two of
  them got down to 1 and 2 free blocks.
- 3072 MB is not enough. It dropped 4 times under the same pressure
  with compaction held back. That run has no usable trace.
- Why the rate moved with the hour is not proved. First-boot app
  downloads differed between runs, but nothing ties them to a drop.

Loopback traffic on the Mac is not the cause. Plain localhost TCP
returned 180 rounds of 16 MiB whole. adb returned 474 blobs of 8 MB
whole.
