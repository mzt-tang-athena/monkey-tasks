---
title: The Android lane runs on verify
created: 2026-12-24
priority: normal
assignee:
pr:
depends: [20261224-web-lane-on-verify, "verify ticket `20261224-android-lifecycle-and-step-cli` (mzt-tang-athena/verify)"]
---

## Spec

Design unit 3.3 of the verify program
(`docs/reference/design.md` in mzt-tang-athena/verify). verify is the
shared verification package. Its `verify android launch`, `doctor`,
`<step>` and `cleanup` take over a group of scripts in
`.claude/skills/verify-monkey-tasks/scripts/`. Those scripts hold the
emulator lifecycle, the adb driver, the ui reader, and the frame,
colour and shade readers.

The verify ticket in `depends` itself waits on
`20261224-gate-takes-the-template-heavy-lock`, because verify wraps its
heavy commands with the checkout's `scripts/heavy.sh`. Both wait on the
heavy lock move into project-template, which the operator decided on
2026-12-24. Do not claim this ticket before they ship.

- Add the `android` block to the adapter from
  `20261224-web-lane-on-verify`. It names the package id and the
  `android-apk.sh` command. It holds the device image and size, and the
  fixed AVD name for the release smoke. It also holds the folder grant,
  the notification permission, the `ready` handle and the base port.
- The 21 bash journeys in `journeys/android-*.sh` and the release smoke
  call `verify android` instead of `android-drive.sh`.
- The `note` step becomes a probe that runs `adb exec-out cat` on a vault
  path. `android-seed.ts` stays as the seed command.
- Delete the scripts that moved, and their tests. They are the adb
  driver, the ui reader, and the frame, colour, shade and press readers.
  They also include the launch, doctor, cleanup, idle-watch and port
  scripts.
- Keep cold start (`android-coldstart.sh`, `coldstart.mjs`,
  `coldstart.pbtxt`), `sync-peer.mjs`, `android-handle.mjs`,
  `android-apk.sh` and the JS swap. Edit the Makefile targets that ran a
  deleted file.
- A journey that hits an ambiguous handle now fails with the count.
  Scope it with a `>>` parent handle, and list each scoped handle in the
  PR.

## Acceptance

- [ ] On the Linux home server, all 21 Android journeys pass, and so
      does the release smoke. Evidence file names match base.
- [ ] `scripts/release.sh` runs the smoke on the fixed AVD.
- [ ] The PR lists every ambiguous handle that needed a `>>` scope.
- [ ] No moved script or test remains. Every Makefile target and
      script that named one still runs.
- [ ] `scripts/gate.sh full` passes on the Linux home server.

## Outcome

(filled in before moving to done/)
