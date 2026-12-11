---
title: Every task patch checks the note and retries
created: 2026-12-10
priority: high
assignee: omp
pr: 301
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
- A tick's end state includes its next note. Before `settleTask`
  makes one, it looks for a note that links back to the task.
- The look lists the task's folder once. Its candidates are
  `<title> <day>.md`, then `<title> <day> 2.md`, `3` and up, in the
  order `spawnFileName` counts them.
- It reads each in turn. A candidate whose `recurrence previous`
  link differs belongs to another series, and the look skips it.
- It keeps the first match, edited or not, and writes only the
  completion.
- When a row already holds the kept note's uri, that row's id wins
  and the pending row goes. Fix `placeSuccessor` in
  `use-toggle-task.ts`, which today inserts a second row.
- A tap can queue on the pending row before it goes. That tap
  lands on the surviving row. It never posts "the task is no longer
  in the list".
- Add `CompleteOptions.at`, the time a tick counts from. An in-app
  tick passes its tap time. It reaches the three reads that pick a
  day in `task-actions.ts`:
  - `completeTask`'s moved due, `tickedDue(before, at)`;
  - `settleTask`'s `nextDue(before, at)`;
  - `spawnInput`'s anchor, `tickedDue(task, at)`.
- The ADR lists three known limits. Two make a second note, as
  today:
  - a quest ticked again on a later day;
  - a next note renamed in Obsidian after a kill, then replayed.
- A hand copy under a counter name carries the same link. The look
  keeps the first in counter order and makes nothing.
- That lookup replaces the `kept` option. A retry after
  `SuccessorKeptError` finds its note the same way.
- The order stays: the next note, then done (ADR 0027).

## Acceptance

- [x] A model test runs random patches and a fake outside writer
      that edits other lines between each read and write. Every
      outside line survives, and every patch lands or fails after
      three tries. It passes 10,000 rounds.
- [x] A unit test per write shows the write reads a changed note
      again and keeps the outside line.
- [x] A unit test makes the next note, stops before done, then
      ticks again. The task ends done with exactly one next note.
- [x] The same for Didn't do.
- [x] A quest: call `completeTask` with a fixed `at`, stop before
      done, then call it a day later with the same `at`. One next
      note, named for that `at`.
- [x] A kept next note settles with a tap queued on its pending
      row. The tap lands on the surviving row, with no failure.
- [x] A look that meets a candidate linked to another task skips
      it and makes the next counter.
- [x] A fresh tap after a restart, with rows read from disk,
      leaves one next note and one row for it.
- [x] A tap again after `SuccessorKeptError` leaves one next note
      and one row for it.
- [x] An untick that keeps an edited next note, then a tick, leaves
      one next note and one row for it.
- [x] The web suite passes.

## Outcome

Landed in PR 301.

- `patchTaskNote` and `patchTaskText` read, apply an end state, check
  and retry three times. Tick, untick, field change, reorder and its
  undo, and the reminder writes use them. A model test runs 10,000
  rounds with an outside writer, and each write has its own retry test.
- `settleTask` finds a next note by its `recurrence previous` link. It
  replaces the `kept` option. Three paths end with one next note and
  one row. They are a fresh tap after a restart, a retry after
  `SuccessorKeptError`, and a tick after a kept untick.
- `CompleteOptions.at` reaches the three day-picking reads. A tap
  passes its tap time and a press its press time.
- eslint catches the top-level `src/lib` adapter import, the dynamic
  writer import, and aliased and qualified writer casts. A test keeps
  raw writes out of stores, features and routes.

Next: steps 3 to 5 of the ADR, `20261210-fast-taps-on-a-tick`,
`20261210-alert-stores-survive-a-kill` and
`20261210-reminder-buttons-feel-instant`. `0065-list-menu-actions` and
`20261130-app-repeats-on-series` should use `patchTaskNote` when they
land.
