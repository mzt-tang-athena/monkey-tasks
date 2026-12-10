---
title: A reminder's buttons feel instant
created: 2026-12-10
priority: normal
assignee:
pr:
depends: [20261210-one-lane-for-vault-writes]
---

## Spec

On the phone, a tap on Done or another button on a reminder takes
a while to act. The notification stays up until the whole write
ends. The operator expects it to go at once, with the write
after.

ADR `20261125-reminder-buttons-run-in-the-background` runs each
press in a background task, and says a slow phone can take a few
seconds. Measure where the time goes first, such as JS start,
reading the vault, or the write.

- Measure a press from tap to dismiss, on the release APK, with
  the app killed and with it open. Set one target for each from
  those numbers. Write both in Outcome before the change.
- Dismiss the notification at once, and finish the write after.
- A write that fails still posts its failure, as the ADR says.
- Follow ADR `20261210-how-the-app-writes-the-vault`. A button,
  the Snooze sheet and Retry each make a press. The press goes
  into its own file in the app's folder, named after its key. Then
  the notification clears, and the vault lane runs it.
- The press file is the press's one record. It replaces
  `lib/alerts/handled.ts` and its claim. Delete `claimPress`,
  `releasePress` and the `retry` option.
- A press file is waiting or landed. Each change of state writes
  a temporary file, then moves it into place.
- Each JavaScript start runs every waiting press and drops a torn
  temporary file. A landed file stays six hours, then goes.
- A press that fails records its failure, then its file goes.
- A press whose key already has a file adds nothing. The lane
  holds one job per key.
- A press names the note, the action and the ring it answered. It
  writes nothing when the note no longer rings at that time.

## Acceptance

- [ ] The notification goes within the open-app target and the
      killed-app target from Outcome.
- [ ] The note still changes, with the app killed or open.
- [ ] A failed write still posts a notification and a Retry.
- [ ] A test kills at each point the ADR's kill table names. Each
      next start ends with the note changed once and no waiting file.
- [ ] A test runs one press file twice. The note changes once.
- [ ] A test fails a press, then presses again. The second press
      acts.
- [ ] A press whose ring a later edit moved writes nothing.
- [ ] Before and after timings, from the emulator, both cases.

## Outcome
