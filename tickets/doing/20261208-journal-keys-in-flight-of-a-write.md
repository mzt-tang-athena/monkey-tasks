---
title: A key in flight of a write, and a tap during a failed save
created: 2026-12-08
priority: normal
assignee: work-laptop
pr:
depends: []
---

## Spec

The Journal keeps the session's lines in the field (ADR
20261127-journal-tap-to-write, amendment 2026-12-08). Three gaps
remain around a write that lands while a key is in flight.

### One: an in-flight key reads as the app's on a tie

The editor reads a key still in flight against the text before the
write only when that run is smaller. On a tie it reads as the app's
key. Two shapes go wrong.

A tap writes `a\nb` over `a`, and the operator presses Return. The
Return gives `a\n`: the line `b` goes, and the Return's new line never
starts. Repro in `block-editor.test.tsx`, "reads a Return in flight as
a delete on a tie".

The editor drops a delete whose run is not at the app's caret. The run
comes from the older text, so `applyEdit` finds no such text at the
caret and returns the text unchanged.

The reviewer's fuzz of every event order, with in-flight deletes,
swallowed 603 keys in 20,000 rounds. The window is one frame, so this
is rare in the app, and it still loses a key.

The fix needs a rule that never deletes text the app wrote after the
key left. One candidate: apply an in-flight key at the app's caret as
an insert. The next key's report then carries any delete. Another:
hold the key until the field reports the text it holds. Then apply it
against that text. Both need the caret to stay put.

### Two: a tap during a failed save drops the typed line

`use-journal-writing.ts` `edit` saves the open session and commits the
new one in the same frame. The save's `update(id, ...)` checks the id,
so a failure lands nowhere. The toast's retry then saves the new
block, and the typed line leaves.

Repro: type `kept` in one block, make the next save reject, and tap
another line. The toast shows, and the line leaves. The probe is a
hook test with a mocked `useSaveJournal`.

One fix: keep the failed session and its text for the retry, beside
`current`. Another: commit the new session only after the save
settles, which holds the tap for one round trip.

### Three: a deleted held line stays in the field

Another app deletes a line inside the open block. The field still
shows it, and no row shows, because a row is a line the field lacks.

The save is safe. `planEdit` returns `unchanged` when the session
changed nothing. A typed line then writes only the session's own
lines: with the field on `a\nb` and the note on `a`, typing `c`
writes `- a\n- c\n`. The lost line stays lost. Tests in
`format.test.ts` pin both.

The note is right, and the field lies until the session closes. The
gap is the display. One fix: rebuild the field's text from the note
when the session changed nothing, and carry the caret with
`caretAfter`. That costs a text write under the operator's caret, so
it needs care.

## Acceptance

- [ ] The every-order fuzz runs in-flight deletes and loses no key.
- [ ] A Return in flight adds its line, and keeps the app's line.
- [ ] An in-flight delete never removes a line the app wrote.
- [ ] A tap during a failed save keeps the typed line for the retry.
- [ ] A line another app deleted leaves the field, or the ticket says
      why it stays.

## Outcome

(filled in before moving to done/)
