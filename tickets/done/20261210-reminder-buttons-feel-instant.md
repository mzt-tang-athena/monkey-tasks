---
title: A reminder's buttons feel instant
created: 2026-12-10
priority: normal
assignee: omp
pr: 303
depends: [20261210-one-lane-for-vault-writes, 20261210-task-patches-check-and-retry, 20261210-alert-stores-survive-a-kill]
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
- Step 5 of ADR `20261210-how-the-app-writes-the-vault`. A button,
  the Snooze sheet and Retry each make a press. The press goes
  into its own file in the app's folder, named after its key. Then
  the notification clears, and the vault lane runs it.
- The press file is the press's one record. It replaces
  `lib/alerts/handled.ts` and its claim. Delete `claimPress`,
  `releasePress` and the `retry` option.
- A press file is waiting or landed. It uses step 4's helper: each
  change of state writes a temporary file, then moves it into
  place. A whole temporary file with no target is the press; a
  torn one goes.
- Each JavaScript start hands every waiting press to the lane at
  once, and the lane orders them. The lane stays busy across them,
  so the deferred read runs once, after the last. A landed file
  stays six hours, then goes.
- A press that fails records its failure, then its file goes.
- A press whose key already has a file adds nothing. The lane
  holds one job per key. In the background, the headless task and
  the live listener both get one press; this rule makes it act
  once.
- A press names the note, the action, the ring it answered, and
  its press time. It writes nothing when the note no longer rings
  at that time. It passes the press time as step 2's
  `CompleteOptions.at`, so a replayed quest press names the same
  next note.
- Update `docs/write-paths.md`: the press file replaces
  `claimPress` there.

## Acceptance

- [x] The notification goes within the open-app target and the
      killed-app target from Outcome.
- [x] The note still changes, with the app killed or open.
- [x] A failed write still posts a notification and a Retry.
- [x] A test kills at each point the ADR's kill table names. Each
      next start ends with the note changed once, exactly one next
      note for a repeat, and no waiting file.
- [x] A test runs one press file twice. The note changes once.
- [x] A test kills a quest press after its next note, then
      replays it a day later. The task ends done with exactly one next note,
      the one the press time names.
- [x] A test fails a press, then presses again. The second press
      acts.
- [x] A press whose ring a later edit moved writes nothing.
- [x] `docs/write-paths.md` names no `claimPress`.
- [x] Before and after timings, from the emulator, both cases.

## Outcome

### Before the change

Measured on the release APK, 1.5.0, on the port 5584 emulator (API
35). The tap time is the system's `notification_action_clicked`
event. The gone time is `notification_canceled`. Both come from the
events log, so no adb round trip enters a number. The write time is
the pressed note's mtime. The vault held the sample notes and the
probe notes.

| Case | Tap to gone | Tap to the write |
| --- | --- | --- |
| App open | 1.14, 1.18, 1.20 s | 1.02, 1.13, 1.14 s |
| App killed | 2.47, 3.53, 4.75 s | 2.42, 3.42, 4.32 s |

A quiet-vault run measured 0.30 s open and 2.64 s killed. In every
run the notification left 0.04 to 0.44 s after the note write. It
waited for the write. With the app killed, the JS start alone took
2.1 to 2.4 s. That is the gap between the tap and the press.

### Targets

- Open: the notification goes within 0.4 s of the tap.
- Killed: within 3.0 s, since the JS start costs 2.1 to 2.4 s.
- Both: the notification goes before the write ends, whatever the
  write costs.

### After the change

Same APK, emulator and method, on the next device day. The press
writes its file, clears the ring, then runs the write.

| Case | Tap to gone | Tap to the write |
| --- | --- | --- |
| App open | 0.17, 0.27, 0.36 s | 1.25, 1.77, 2.37 s |
| App killed | 2.04, 2.06, 2.74 s | 2.95, 3.14, 3.34 s |

Both targets hold. The ring left 0.6 to 2.1 s before the write ended.
Before, it waited for the write. Open fell from 1.14-1.20 s to
0.17-0.36 s. Killed fell from 2.47-4.75 s to 2.04-2.74 s. The rest of
that time is the JS start.

Two more proofs on the emulator:

- Killed mid-press. A tap, then `pkill` 2.4 s later: the ring was
  already gone and the note still open. The next app start ran the
  press file, and the first read waited for the lane. The note ended
  done, with no second press.
- A failed press. I removed the note, then pressed Done. A "Done did
  not save" notice posted, naming the gone note. The list
  shows its Retry from `use-action-failures`.

### What landed

- `lib/alerts/press-file.ts` keeps one press per key in its own file,
  waiting or landed, through the step 4 helper.
- `lib/alerts/json-store.ts` lists a prefix and deletes a key's file
  and temp (`listJson`, `deleteJson`), and removes a torn lone temp.
- `performAlertPress` keeps the file, clears the ring, then runs the
  lane write. `resumePresses` hands every waiting press to the lane at
  each JS start, from `stores/tasks/press-start.ts`.
- `applyAlertAction` writes nothing when the note no longer rings at
  the press's minute.
- The app drops `claimPress`, `releasePress`, `handled.ts` and the
  `retry` option.
