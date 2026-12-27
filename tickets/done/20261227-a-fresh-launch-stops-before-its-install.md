---
title: A fresh launch stops before its install
created: 2026-12-27
priority: normal
assignee: work-laptop
pr: 396
depends: []
---

## Spec

On 2026-12-27 one of 7 launches on a fresh Mac AVD failed. It said
`booted` at 21 s and exited 1. The next launch reported
`dev.monkey.monkeytasks is not installed`. The review kept no error
line, so the command that failed is unknown.

What the logs do show:

- adbd restarted as root at 09:37:47.1, and the link came back at
  09:37:48.4. The next launch began at 09:37:49.1.
- The failed launch ended within about 0.7 s of that link. A normal one
  needs about 3 s from there to its install. The install never ran.
- No link dropped after the restart.

That leaves `adb root` and the first settings commands after it.
`adb root` can exit 1 with `unable to connect for root: closed` even
when adbd restarts. PR 336 saw it refuse on a fresh boot. Nothing ties
this launch to that.

One booted emulator then ran 124 rounds of `adb unroot`, `adb root` and
the next four commands. None failed. A fresh boot may still differ.

A launch now keeps its own last adb command, the error and the status in
`launch-last-adb.txt` in its run folder. Read that file the next time.

## Acceptance

- [x] A saved file names the command that failed and its error.
- [x] The launch no longer fails that way, with the cause fixed and no
      blind retry.

## Outcome

`launch-last-adb.txt` named it on 2026-12-28: `adb root` exited 1 with
`unable to connect for root: closed`. `adbd` had restarted as root, and
the link closed before the reply arrived. A launch in the PR 390 review
saved the same two lines. The launch in the PR 383 review has the same
shape, but its error line was not kept.

The launch now ignores that one exit status. It polls `id -u` until the
shell answers 0, within the existing launch wait. If the shell never
turns root, it fails with the uid and the `adb root` output. No command
runs `adb root` twice. No other launch command restarts `adbd`.
