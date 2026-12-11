---
title: One lane for every vault write
created: 2026-12-10
priority: high
assignee: omp
pr: 299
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
  queue and the lane are both empty.
- The lane has no query client, so it tells listeners when a job
  starts and when it goes idle. Idle means the lane's queue is
  empty: no job runs and none waits.
- One listener bridges them. It needs the vault root for
  `tasksKey(root)`, so it lives in the tasks store:
  - a press starting calls `deferRead` on the task read, and does
    not await it;
  - the lane idle, with no vault mutation pending, runs
    `runDeferredReads`.
- A vault-queue write keeps its own `deferRead` in `onMutate`,
  before it enters the lane.
- The lane never awaits a read or the listener. Reads wait for the
  lane, so no wait can loop.
- The bridge covers the cached task reads only. A press writes only
  task notes. A press can start with the task editor open. The
  editor's text check then shows "The note changed on disk".
  Keep that check.
- Mount the listener once, at the app root, with the tasks store's
  provider. Never per screen.
- The vault queue, `VAULT_SCOPE` and the failure list stay.
- The lane leaves a breadcrumb per job with a running number. A
  crash log then shows one sequence for presses and taps.
- Update `docs/write-paths.md`.

## Acceptance

- [ ] A unit test runs a press and a tick on one note, with a slow
      memory adapter. The two writes never overlap.
- [ ] A test file with `@ts-expect-error` proves the reader from
      `useVault()` and `defaultAdapter()` has no `write`. It proves
      that and nothing more.
- [ ] A lint test: a file outside `lib/vault` that imports the
      writer fails eslint.
- [ ] A unit test starts a press, then a read. The read waits until
      the press leaves the lane.
- [ ] A unit test starts a read past the gate, then a press. The
      press cancels the read, and it runs again once the lane is
      idle. Its rows show the press.
- [ ] A unit test queues two presses behind a read past the gate.
      The deferred read runs once, after the second press, and
      never between the two.
- [ ] A unit test opens the task editor, runs a press on its task,
      then saves. The save shows "The note changed on disk", and
      the note keeps the press.
- [ ] Emulator, app open and in front. Press Done on a repeating
      task's reminder, then tick it in Lists. This proves the
      `_layout.tsx` listener path. One next note results, and the
      breadcrumbs show one sequence.
- [ ] Emulator, app in the background. Press Done, then bring the
      app forward and tick at once. This proves the headless task in
      the running host. One next note, one sequence.
- [ ] The same background press also reaches the live listener.
      The breadcrumbs show both callers and one lane job.
- [ ] Emulator, app killed. Press a button and open the app at once.
      This proves the headless host that a screen takes over. One
      write lands, in one sequence. The first list read waits for the
      press and shows the changed note.
- [ ] The web suite and the emulator tick journey pass.

## Outcome

Step 1 of the ADR landed in #299.

- `lib/vault/lane.ts` runs every note write one job at a time. It runs
  outside React. Each job leaves a numbered breadcrumb, and the lane
  tells listeners when a job starts and when it drains.
- `VaultReader` and `VaultWriter` split the port. `useVault()` and
  `defaultAdapter()` hand out a reader. Only a lane job gets the
  writer. An eslint rule keeps the writer's import inside `lib/vault`.
- The four vault-queue write files and `performAlertPress` run their
  file work in `runInLane`. A press enters the lane before the alarm
  turn, so a write never waits for the alarm chain.
- `vaultIdle` waits for the lane. One listener in the tasks store
  defers the cached task read for a press. It runs the read when the
  lane drains with no vault mutation pending.
- Proof: unit tests (overlap, reader type, lint rule, read gate, two
  queued presses, stale editor save). Emulator journey
  `journeys/android-one-lane.sh` on a release APK: press and tick on
  one task with the app in front, background and killed. Each path
  leaves one next note and one lane sequence; the killed path opens on
  a done row.
- Next: step 2, `20261210-task-patches-check-and-retry`, builds the
  checked patch helper on this lane.
