---
title: Each emulator port gets its own AVD by default
created: 2026-12-04
priority: normal
assignee: omp
pr: 283
depends: []
---

## Spec

`android-env.sh` names the AVD `monkey-tasks-verify` unless
`ANDROID_VERIFY_AVD` says otherwise. Two lanes on two ports then
share one AVD. The second launch fails, because the emulator refuses
to run one AVD twice. On 2026-12-04 three lanes hit this. Each one set
`ANDROID_VERIFY_AVD=monkey-tasks-verify-<port>` by hand, and two lost
time first.

- Default the AVD name to `monkey-tasks-verify-<port>`.
- A missing AVD already gets made on launch from `SYSTEM_IMAGE` and
  `DEVICE_PROFILE` (`android-launch.sh`). Reuse that path.
- Keep `ANDROID_VERIFY_AVD` as an override.
- The release smoke passes no AVD today. Pin it to
  `monkey-tasks-verify` in `release.sh`. Then it keeps its SAF grant,
  and a release never walks the picker.

A lane also saw the emulator degrade after about two hours: no RGB
frames and a crashed accessibility service. A cold boot fixed it.
Note it in the skill if a per-port AVD doesn't make it go away.

## Acceptance

- [x] Two lanes on ports 5582 and 5584 boot at once with no AVD set.
- [x] `ANDROID_VERIFY_AVD` still picks the AVD when set.
- [x] The release smoke runs on `monkey-tasks-verify`, with its grant.

## Outcome

Each port boots its own AVD now. `android-env.sh` defaults the name to
`monkey-tasks-verify-<port>`, and `ANDROID_VERIFY_AVD` still names
another one. A missing AVD still gets created on launch, so a new port
needs no setup. `scripts/release.sh` pins `ANDROID_VERIFY_AVD` to
`monkey-tasks-verify` for the smoke, and `test-release.sh` asserts it.

The first launch on a fresh per-port AVD walks the folder picker once.
That needs no hand step; launch taps through to ALLOW. A fresh AVD can
also mount `/sdcard` a few seconds after `boot_completed`, so launch now
waits for it before the seed.

Proved on 2026-12-07 on ports 5586 and 5588, because two other lanes
held 5582 and 5584:

- Both ports booted at once with no `ANDROID_VERIFY_AVD` set, each on
  its own AVD, in four runs. The launch created 5588's AVD.
- 5586 and 5588 each reached a task row. A fresh AVD walked the picker
  and granted the folder once.
- `ANDROID_VERIFY_AVD=monkey-tasks-verify-b` booted that AVD on 5586,
  and `android-doctor.sh` read it back from the device.
- `scripts/release.sh 1.4.1 --dry-run` printed the pinned smoke step.

A per-port AVD does not stop a long emulator run from degrading. The
skill now says to cold boot it.

The smoke still runs `FRESH=1`, which clears the app data and so walks
the picker on every release. The pin stops two lanes sharing the AVD; it
does not remove that walk.
