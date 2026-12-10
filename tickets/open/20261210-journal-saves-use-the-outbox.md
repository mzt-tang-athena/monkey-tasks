---
title: Journal saves use the outbox
created: 2026-12-10
priority: normal
assignee:
pr:
depends: [20261210-every-task-write-uses-the-outbox]
---

## Spec

Step 4 of ADR `20261210-how-the-app-writes-the-vault`. The Journal
save becomes an outbox intent, so it shares the one writer and
survives a kill.

- A Journal edit is already close to an intent: a block, its time
  and its lines (`JournalEdit` in `lib/journal/format.ts`).
- Two saves of one block in a row keep only the last.
- The stop rule stays: a block another app changed stops the save,
  and the page keeps the text (ADR `20261127-journal-tap-to-write`).
- `useSaveJournal` and its own mutation go.

## Acceptance

- [ ] A Journal line saved just before a kill lands on the next start.
- [ ] The Journal web specs and the device journey pass.

## Outcome
