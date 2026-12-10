---
title: A reminder's buttons feel instant
created: 2026-12-10
priority: normal
assignee:
pr:
depends: [20261210-one-outbox-for-vault-writes]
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
  the app killed and with it open.
- Dismiss the notification at once, and finish the write after.
- A write that fails still posts its failure, as the ADR says.
- Follow the write model the investigation ticket picks. ADR
  `20261210-how-the-app-writes-the-vault` makes a press save an
  intent into the outbox, clear the notification, and drain after.
  The Snooze sheet and the failure Retry use the outbox too, so the
  alarm chain stops writing notes.

## Acceptance

- [ ] The notification goes within 300 ms of the tap.
- [ ] The note still changes, with the app killed or open.
- [ ] A failed write still posts a notification and a Retry.
- [ ] Before and after timings, from the emulator.

## Outcome
