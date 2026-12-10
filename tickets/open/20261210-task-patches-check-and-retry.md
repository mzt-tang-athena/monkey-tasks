---
title: Every task patch checks the note and retries
created: 2026-12-10
priority: high
assignee:
pr:
depends: [20261210-how-the-app-writes-the-vault]
---

## Spec

Step 2 of ADR `20261210-how-the-app-writes-the-vault`. Untick, a
field change and a reorder read the note, then write with no check.
They bury a LiveSync write that lands between the two.

- One function patches a task note. It reads the file, applies the
  change to that text, and writes with `writeNoteIfUnchanged`.
- A changed file means read and apply again, up to three times. The
  third failure reports as the write's failure, as today.
- The change is an end state: it sets fields, and writes nothing
  when the note already holds them.
- Tick, untick, a field change, a reorder and its undo, and the
  reminder writes in `task-actions.ts` use it.
- Step 1's writer type keeps every note write in the lane. This
  step narrows task notes further: inside the lane, only this
  function and the create paths write a task note. A lint rule or
  a test catches any other `write` of one.
- Deletes keep their read right before the remove.

## Acceptance

- [ ] A model test runs random patches and a fake outside writer
      that edits other lines between each read and write. Every
      outside line survives, and every patch lands or fails after
      three tries. It passes 10,000 rounds.
- [ ] A unit test per write shows the write reads a changed note
      again and keeps the outside line.
- [ ] The web suite passes.

## Outcome
