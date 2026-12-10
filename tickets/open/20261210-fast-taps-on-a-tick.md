---
title: Fast taps on a tick settle at once
created: 2026-12-10
priority: normal
assignee:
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
- The note gets one write for the end state, not one per tap.
- Follow ADR `20261210-how-the-app-writes-the-vault`. A tick still
  waiting in the vault lane gives way to a newer tick of its task.
  It writes nothing. Its rows settle as the newer tick's.
- A repeat's next note follows the last tap: at most one exists.

## Acceptance

- [ ] Ten fast taps end with the row and the note in one state.
- [ ] The note sees at most two writes: the one running, and the last.
- [ ] Ten fast taps on a repeat leave at most one next note.
- [ ] The animation plays once per state change, not once per tap.
- [ ] Frames from the emulator show it.

## Outcome
