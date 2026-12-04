---
title: Each emulator port gets its own AVD by default
created: 2026-12-04
priority: normal
assignee: omp
pr:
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

- [ ] Two lanes on ports 5582 and 5584 boot at once with no AVD set.
- [ ] `ANDROID_VERIFY_AVD` still picks the AVD when set.
- [ ] The release smoke runs on `monkey-tasks-verify`, with its grant.

## Outcome

(filled in before moving to done/)
