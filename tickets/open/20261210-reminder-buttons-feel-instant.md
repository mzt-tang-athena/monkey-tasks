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
  the app killed and with it open.
- Dismiss the notification at once, and finish the write after.
- A write that fails still posts its failure, as the ADR says.
- Follow ADR `20261210-how-the-app-writes-the-vault`. A press goes
  into its own file in the app's folder. Then the notification
  clears, and the vault lane runs it.
- Write the file under a temporary name, then move it into place.
  The next start runs any press file left over and skips a torn
  temporary file.
- A press names the note, the action and the ring it answered. It
  writes nothing when the note no longer rings at that time.
- The file goes when the write lands or the app records its failure.
- `lib/alerts/json-store.ts` writes the whole file in place, so a
  kill mid-write empties the press records. Write a temporary file
  and move it into place there too. expo-file-system deletes the
  target before an overwrite move. A read then falls back to the
  temporary file when the target is missing.

## Acceptance

- [ ] The notification goes within 300 ms of the tap.
- [ ] The note still changes, with the app killed or open.
- [ ] A failed write still posts a notification and a Retry.
- [ ] A press file left by a killed app runs on the next start.
- [ ] A test runs one press file twice. The note changes once.
- [ ] A test leaves a torn temporary file and a half-written store.
      Every other press and record survives.
- [ ] A press whose ring a later edit moved writes nothing.
- [ ] Before and after timings, from the emulator.

## Outcome
