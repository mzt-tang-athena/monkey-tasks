---
title: The verify scripts refuse an emulator port above 5584
created: 2026-11-24
priority: normal
assignee: work-laptop
pr: 343
depends: []
---

## Spec

On this box, adb loses an emulator whose console port sits above 5584.
The icon lane's run on 5586 died on 2026-11-24, and the same run on
5576 worked. Lanes pick their own `ANDROID_VERIFY_PORT`, so the next
one to pick 5586 loses an hour.

- Find the cause first: the adb server's port scan range, or a clash
  with another listener on the box.
- If the limit is real, `android-env.sh` refuses a port above it with
  a line that names the cause. An odd port gets refused too, since the
  console takes the even one.
- The verify skill names the usable range.

## Acceptance

- [x] A run on a high port shows the cause.
- [x] A port above the limit fails at once, with the reason.
- [x] The skill names the usable ports.

## Outcome

The cause is the adb server's scan range. In adb's
`client/transport_emulator.cpp`, the server tries adb ports 5555 to 5585
once, when it starts. Each adb port's console sits one below it, so it
finds consoles 5554 to 5584. An emulator outside that range shows up
only when it registers with a server that is already up. A later server
never finds it. The release smoke's `adb kill-server` makes one.

That fits the runs on 5586 and 5588 on 2026-12-07, in ticket
`20261204-each-port-gets-its-own-avd`. They booted while the server
was up, so they worked.

`android-port.sh` now refuses an odd port, a port outside 5554 to 5584,
and anything that is not a port number. The line names the reason and
the usable range. `android-env.sh` sources it, so every android script
and journey refuses at once. `heavy-emulator.sh` and
`android-release-smoke.sh` source it before the heavy lock. A bad port
never waits. `test-android-port.sh` runs in `make ci`.

adb reads `ADB_LOCAL_TRANSPORT_MAX_PORT` to widen the range. The scripts
keep the default instead. Every start of the shared server would need
the variable. The server also reads it only after its first scan began.
Sixteen lanes is more than this host runs.

Not proven here, since the work laptop has no Android SDK. The PR names
the commands that confirm the cause on athena. It also names the check
that no other listener holds 5586 or 5587.
