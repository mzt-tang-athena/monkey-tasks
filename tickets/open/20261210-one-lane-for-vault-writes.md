---
title: One lane for every vault write
created: 2026-12-10
priority: high
assignee:
pr:
depends: [20261210-how-the-app-writes-the-vault]
---

## Spec

Step 1 of ADR `20261210-how-the-app-writes-the-vault`. Today a
reminder press and a tap in the app run on two queues. They can
write one note at once. `docs/write-paths.md` maps them.

- Add one lane in `lib/vault`: a plain module that runs note writes
  one at a time. It needs no React and no query client.
- The vault queue's writes run their file work in it:
  - `stores/tasks/mutations/use-vault-mutation.ts`;
  - `stores/journal/mutations/use-save-journal.ts`;
  - `stores/inbox-notes/mutations/use-save-note.ts`;
  - `stores/inbox-notes/mutations/use-create-note.ts`.
- `performAlertPress` runs its note write in the lane. That covers
  the button task, the open app, the Snooze sheet and Retry.
- A write leaves the lane before its alarms move. Work in the lane
  never waits for the alarm chain in `reminder-sync.ts`.
- The vault queue, `VAULT_SCOPE`, `vaultIdle` and the failure list
  stay as they are.
- The lane leaves a breadcrumb per job with a running number. A
  crash log then shows one sequence for presses and taps.
- Update `docs/write-paths.md`.

## Acceptance

- [ ] A unit test runs a press and a tick on one note, with a slow
      memory adapter. The two writes never overlap.
- [ ] On the emulator, keep the app open. Press Done on a repeating
      task's reminder and tick the same task in Lists. One next note
      results, and the breadcrumbs show one sequence.
- [ ] On the emulator, kill the app, press a button, and open the
      app at once. One write lands, in one sequence.
- [ ] The web suite and the emulator tick journey pass.

## Outcome
