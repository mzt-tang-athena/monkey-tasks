---
title: A native dismiss on a reminder press
created: 2026-12-11
priority: normal
assignee:
pr: 331
depends: [20261210-reminder-buttons-feel-instant]
---

## Spec

A press on a reminder clears its notification from JS. With the app
killed, the JS start costs about 2.1 s. The notification then sits
for 2.0 to 2.7 s after the tap.

expo-notifications 58.1.5 has no dismiss-on-action option.
`NotificationsService.kt:781` says "Action buttons do not dismiss."

- A patch-package change can dismiss in the native code that takes
  the press, before JS starts.
- It moves the killed case from about 2.1 s to about 0.1 s.
- It gives up the kill table's "notification still up" row for a
  kill before the press file exists.
- A lost press then has nothing to retry from.
- That changes the kill table, so the work needs an amendment to
  ADR `20261210-how-the-app-writes-the-vault`.
- A patched `node_modules` file costs a patch to keep across each
  expo-notifications upgrade.
- The press file and the lane stay as they are.

## Options

1. Patch the native dismiss, first thing.
   - Cancel the notification in `onReceiveNotificationResponse`,
     before the handling delegate runs.
   - Fastest. A kill in the 0.1 s gap loses the press.
   - Needs the ADR amendment and a patch to maintain.

2. Patch the native dismiss after a marker.
   - Native writes its own press marker, then dismisses.
   - JS still writes the press file and runs the lane.
   - Keeps the no-loss rule. Adds a second record, which the ADR
     warned against.

3. Move the press file write into native.
   - Kotlin writes the key, action and ring, then dismisses.
   - JS reads the same file at start.
   - One record, fast, no loss. The most work, and the highest bar
     to prove on the emulator.

4. Keep the JS dismiss.
   - 2.0 to 2.7 s killed, 0.2 to 0.4 s open.
   - No lost press, no patch, no ADR change.
   - Nothing to build; the ticket closes as not worth it.

5. Drop the action buttons.
   - Open the app on a tap, as Snooze does, and act there.
   - Loses the one-tap press and the killed case.

## Decision

- Option 4, keep the JS dismiss. Look again after presses-and-alarms-on-the-db. (2026-12-16)

## Acceptance

- [ ] Pick an option, or close this ticket with why not.
- [ ] The pick states what a kill in the gap leaves behind.
- [ ] If option 1, 2 or 3 lands, amend the ADR kill table.
- [ ] If option 1, 2 or 3 lands, prove it on the emulator with
      `dumpsys notification` before and after the tap.
- [ ] The press still acts once, with the app killed and open.

## Outcome

Chose option 4: keep the JS dismiss. No native patch to maintain. Look again after 20261214-presses-and-alarms-on-the-db changes the press path.
