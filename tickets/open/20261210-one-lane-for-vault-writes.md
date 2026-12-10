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
  the headless task, the listener in `_layout.tsx`, the Snooze sheet
  and Retry.
- A write leaves the lane before its alarms move. Work in the lane
  never waits for the alarm chain in `reminder-sync.ts`.
- Only the lane can write. Split `VaultAdapter` in two:
  - a reader with `list`, `read` and the folder lookups, which
    `useVault()` and `defaultAdapter()` hand out;
  - a writer with `write`, `create`, `remove` and `makeFolder`, which
    only a lane job receives.
- A lint rule keeps the writer's import inside `lib/vault`.
- The read gate sees the lane. `vaultIdle` waits until the vault
  queue and the lane are both empty. A lane job that starts while a
  read runs defers that read, as `deferRead` does for a mutation.
- The vault queue, `VAULT_SCOPE` and the failure list stay.
- The lane leaves a breadcrumb per job with a running number. A
  crash log then shows one sequence for presses and taps.
- Update `docs/write-paths.md`.

## Acceptance

- [ ] A unit test runs a press and a tick on one note, with a slow
      memory adapter. The two writes never overlap.
- [ ] tsc fails on an `adapter.write` outside a lane job. A test file
      with `@ts-expect-error` proves it.
- [ ] A unit test starts a press, then a read. The read waits until
      the press leaves the lane.
- [ ] Emulator, app open and in front. Press Done on a repeating
      task's reminder, then tick it in Lists. This proves the
      `_layout.tsx` listener path. One next note results, and the
      breadcrumbs show one sequence.
- [ ] Emulator, app in the background. Press Done, then bring the
      app forward and tick at once. This proves the headless task in
      the running host. One next note, one sequence.
- [ ] Emulator, app killed. Press a button and open the app at once.
      This proves the headless host that a screen takes over. One
      write lands, in one sequence. The first list read waits for the
      press and shows the changed note.
- [ ] The web suite and the emulator tick journey pass.

## Outcome
