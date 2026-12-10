---
title: Decide how the app writes the vault next to LiveSync
created: 2026-12-10
priority: high
assignee: omp
pr:
depends: []
---

## Spec

The operator finds the app's writes error prone. Ticks, reminder
buttons, the Journal and drops each write notes their own way.
LiveSync then syncs the same files from other devices. The
operator asks for the best way to handle it, and for approaches
not yet considered.

This is an investigation. It decides; it builds nothing.

- Map every path that writes a note today. Say who calls it and
  what it reads first. Say how it guards a stale read and how it
  retries. Name the ADRs behind each.
- List the failures seen so far, from tickets, ADRs and fixes:
  lost lines, duplicates, stale ticks, double presses.
- Find out how LiveSync moves a file on the phone, and
  what it does on a conflict.
- Weigh at least three models with their trade-offs. Examples:
  - one write queue with idempotent operations per note;
  - an operation log that replays onto the note;
  - read, merge and compare-and-swap on each write;
  - talk to the LiveSync database directly.
- Pick one, with a step plan that each bug ticket can follow.
- Write the ADR the same day.

## Acceptance

- [ ] An ADR names the write model and the rejected ones.
- [ ] The map of write paths lives in the ADR or beside it.
- [ ] Each step of the plan names the tickets it unblocks.

## Outcome
