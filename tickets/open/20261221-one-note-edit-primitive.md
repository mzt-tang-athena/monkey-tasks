---
title: One note edit for the Journal and the Inbox
created: 2026-12-21
priority: high
assignee:
pr:
depends: [20261221-simulated-vault-with-outside-writers, 20261221-journal-blocks-get-a-stable-address]
---

## Spec

All note writes run one at a time in the lane. Each path still has
its own stale guard, and the two that stay on markdown fail in
different ways:

- The Journal refuses a save when the note changed at all since the
  page read it, even in another block. The user must retry.
- The Journal line merge runs against the page's copy, not the
  file. `mergeInto` keeps both lines when both sides changed one.
- The Inbox editor refuses any outside change during the whole
  session, and offers only a copy or a reload.
- An Inbox create retried after a lost result makes a second note.

Build one primitive, `editNote(target, intent, policy)`, in the lane:

- The intent is a pure function of the fresh file text. The page's
  copy is only the base for a merge, never a precondition.
- Read, apply, compare and write, and re-apply on drift, as
  `patchTaskText` does today.
- With a base, run a line-level three-way merge. Non-overlapping
  edits merge. An overlap returns a conflict, never both lines.
- Read back after the write, and re-run if an outside write landed.
- Keep every byte and line ending the intent did not touch.
- A create takes an idempotency key and a collision policy.
- Return the outcome: written, unchanged, merged, conflict, created.

Move the Journal block edit, Journal append, daily note create,
Inbox save and Inbox create onto it. Record the contract and each
path's conflict policy in an ADR, and update `docs/reference/write-paths.md`.

## Acceptance

- [ ] An outside edit to another block no longer refuses a Journal save.
- [ ] An overlapping edit returns a conflict and keeps the typed text.
- [ ] A non-overlapping Inbox edit merges instead of asking.
- [ ] A retried Inbox create makes one note.
- [ ] The simulated vault passes its invariants for every path.
- [ ] No path outside `lib/vault` calls the writer directly.

## Outcome
