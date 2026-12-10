---
title: Fast taps on a tick settle at once
created: 2026-12-10
priority: normal
assignee:
pr:
depends: [20261210-one-outbox-for-vault-writes]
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
- Follow the write model the investigation ticket picks. ADR
  `20261210-how-the-app-writes-the-vault` makes a tick an end-state
  intent that replaces the one before it. The outbox ticket brings
  the single write. This ticket brings the animation.

## Acceptance

- [ ] Ten fast taps end with the row and the note in one state.
- [ ] The note sees at most one write after the taps stop.
- [ ] The animation plays once per state change, not once per tap.
- [ ] Frames from the emulator show it.

## Outcome
