---
title: Fast taps on a tick settle at once
created: 2026-12-10
priority: normal
assignee: omp
pr:
depends: [20261210-one-lane-for-vault-writes]
---

## Spec

On the phone, tapping a task's tick over and over in Lists
replays the tick animation each time. The row stays stuck in the
animation for as long as the taps go on.

Each tap may also start a write. Many writes on one note in a
second can race with each other and with LiveSync.

- Reproduce it on the emulator with fast taps, and on the web.
- Record what each tap writes to the note.
- A tap during the animation should not restart it. The row
  ends in the state of the last tap.
- Step 3 of ADR `20261210-how-the-app-writes-the-vault`. The skip
  lives in the vault queue, where waiting ticks queue. The lane
  never holds more than one tick, so it cannot skip one.
- When a tick's turn comes, its `run` calls the public
  `getMutationCache().findAll({ mutationKey: [VAULT_SCOPE, "tick"] })`.
  It looks for a paused tick of the same task.
- A scoped mutation waits paused while another runs (query-core
  `types.ts:1829`). The queue uses `networkMode: "always"`, so
  paused means only waiting. Every paused tick sits behind this
  one in the queue, so it came later. Order needs no other check.
- If one waits, this tick writes nothing.
- A skipped tick's rows settle as the newer tick's. Its own next
  note row goes.
- A newer tick that fails rolls its row back to the file. The
  skipped tick's state never landed, so the row skips it too.
- The TanStack queue does not change. No timer or debounce: a
  single tap still writes at once.
- A repeat's next note follows the last tap: at most one exists.

## Acceptance

- [ ] A unit test uses a slow memory adapter. Ten taps during one
      write give at most two writes: the running one and the last.
- [ ] Ten fast taps end with the row and the note in one state.
- [ ] On the emulator, fewer writes than taps, logged per tap.
- [ ] Ten fast taps on a repeat leave at most one next note.
- [ ] The animation plays once per state change, not once per tap.
- [ ] Frames from the emulator show it.

## Outcome
