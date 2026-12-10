---
title: One outbox for vault writes, with ticks first
created: 2026-12-10
priority: high
assignee:
pr:
depends: [20261210-how-the-app-writes-the-vault]
---

## Spec

ADR `20261210-how-the-app-writes-the-vault` picks intents in one
outbox, applied by one writer. This ticket builds the core and moves
the tick onto it. `docs/write-paths.md` maps today's writes.

- An intent names a note and an end state for its fields, such as
  "done" or "open". It never says "flip it".
- The outbox lives in the app's folder, like the press records in
  `lib/alerts/json-store.ts`. The web preview keeps it in local
  storage.
- A newer intent for one field of one note replaces the waiting one.
- One writer drains it, one note at a time: read, patch lines,
  check, write once. A changed file means read and apply again, up
  to three times.
- An intent that already holds on disk writes nothing.
- Before it makes a repeat's next note, the writer looks for one
  with the same `recurrence previous` link.
- The screen shows the last read plus the waiting intents.
- Failures list from the outbox, with Retry and Dismiss.
- Tick and untick move onto it. The other writes stay on the vault
  queue until `20261210-every-task-write-uses-the-outbox`.
- A model test runs random taps and a fake outside writer against
  the memory adapter. Every note must end in the last intent's
  state. No foreign line may go. One repeat makes one next note.

## Acceptance

- [ ] Ten fast ticks on one task write the note once, or not at all.
- [ ] Ten fast ticks on a repeat leave at most one next note.
- [ ] An intent left by a killed app runs on the next start.
- [ ] The model test passes 10,000 rounds.
- [ ] The web suite and the emulator tick journey pass.

## Outcome
