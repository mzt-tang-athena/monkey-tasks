# A reminder gets exact alarms at install

- **Status:** accepted
- **Date:** 2026-12-10

## Context

On 1.5.0 a reminder rang 3 to 4 minutes late on an idle phone. The
operator saw about 15 minutes.

The manifest asked for `SCHEDULE_EXACT_ALARM`. Android 14 and later
deny that permission to a new install. Nothing granted it, so the
library fell back to `AlarmManager.setAndAllowWhileIdle`, an inexact
alarm. Android gives an inexact alarm a window to ring in. The
window is about three quarters of the time until the ring, up to one
hour. A reminder set 20 minutes ahead can ring 15 minutes late.

Measured on the emulator, screen off and Doze forced on, with the
release 1.5.0 APK. `dumpsys alarm` showed `window=+4m6s` and no
`exactAllowReason`. `appops` showed `SCHEDULE_EXACT_ALARM` at
`default`, which means denied. Each ring arrived late:

- a normal reminder, 165 s late.
- a normal reminder, 217 s late.
- an alarm only task, 245 s late.

Settings already let the operator open the switch. A trip there is a
manual step, and the operator never made it.

We ship this app as a sideloaded APK from GitHub releases. It has no
store listing (ADR `20261121-one-script-runs-a-release`). Google Play
allows `USE_EXACT_ALARM` only for an app whose main job is an alarm
clock or a calendar. No store reviews this app, so that rule does not
apply to it.

## Decision

The manifest declares `USE_EXACT_ALARM`. Android grants it at install,
for a new install and for an update. On Android 13 and later the
operator cannot revoke it.

- The weight still picks the delivery. An alarm task uses
  `setAlarmClock`. A normal reminder uses `setExactAndAllowWhileIdle`.
  Both are exact once the app holds the grant.
- A ring already scheduled by 1.5.0 moves to the exact path by itself.
  The notifications library re-registers every stored ring when
  Android replaces the package.
- Settings keeps its row. It shows whether Android allows exact
  alarms, and opens the switch when it does not.

We rejected asking at first launch through the system screen. It costs
a tap, a user can dismiss it, and the reminder set that day
still rings late. We rejected `setAlarmClock` for every ring. It still
needs the same grant, and it puts the alarm icon in the status bar for
every reminder.

## Consequences

- A reminder rings at its minute on an idle phone, with no user step.
- The grant is permanent. Settings can show it but cannot take it back.
  Do Not Disturb access stays a separate, optional grant.
- An OEM battery saver can still defer `setExactAndAllowWhileIdle`.
  An alarm task stays the sure path there, and this ADR keeps it.
- If this app ever goes to Play, the `USE_EXACT_ALARM` declaration
  needs a policy review first.
