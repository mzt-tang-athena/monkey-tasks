---
title: Give the release build memory headroom
created: 2026-12-08
priority: normal
assignee:
pr:
depends: []
---

## Spec

`heavy.sh` runs each heavy job in its own unit. The unit caps memory at
`MONKEY_HEAVY_CAP`, 8G by default.

The release build is the heaviest job. It runs with `CLEAN=1` and four
ABIs. Its peak was 7.8G for 1.4.1, and it has reached 8G on more than one
builds since.

On 2026-12-08 the 1.5.0 release build was OOM-killed at the 8G cap
after 27 minutes. The same build passed with `MONKEY_HEAVY_CAP=11G`.

A release should not need a hand-set cap. Give the build enough room
by default.

The operator offers their PC, `gorillapc`, for React Native and APK
builds. It has 32 GB, and WSL has about 15 GB free. A full gate there
takes 136 s, against 30 min or more on athena.
`scripts/pc-gate.sh` already runs the gate there. Read it for the ssh
and WSL pattern.

First option, the preferred one:

- `release.sh` builds the release APK on `gorillapc`.
- It copies the APK and its checksum back.
- It checks the commit that built the APK, so a stale or wrong
  build never ships.
- The smoke and the publish stay on athena.

Fallback, for when the PC is offline:

- `release.sh` raises the cap for the build step, as the 11G run did.

Another way, if both fall short: give Gradle fewer workers or a smaller
heap, so the peak falls. It may slow the build.

Say why in an ADR if the choice has a trade-off. The PC adds a machine
the release depends on, and the fallback keeps a release possible
without it.

## Acceptance

- [ ] A release build passes with no `MONKEY_HEAVY_CAP` set by hand.
- [ ] With the PC up, the APK builds there and returns with its checksum.
- [ ] `release.sh` refuses an APK built from another commit.
- [ ] The smoke and the publish still run on athena.
- [ ] With the PC off, the build falls back to a raised local cap.
- [ ] A clean local build (`CLEAN=1`, four ABIs) has its peak measured.
- [ ] That peak sits at least 1G under the cap in force.
- [ ] The default cap for other heavy jobs stays at 8G.

## Outcome

(filled in before moving to done/)
