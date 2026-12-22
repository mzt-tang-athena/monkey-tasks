---
title: A key in flight of a write, and a tap during a failed save
created: 2026-12-08
priority: normal
assignee: work-laptop
pr: 333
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

- [x] The every-order fuzz runs in-flight deletes and loses no key.
- [x] A Return in flight adds its line, and keeps the app's line.
- [x] An in-flight delete never removes a line the app wrote.
- [x] A tap during a failed save keeps the typed line for the retry.
- [x] A line another app deleted leaves the field, or the ticket says
      why it stays.

## Outcome

Done in PR 333. The ADR carries an amendment dated 2026-12-21.

One: `block-editor.tsx` opens a window on each write. It lasts until
the field reports the caret the write put there, or 250 ms. In the
window, a tie or one plain key against the older text reads as the
key in flight. A key in flight only inserts, at the app's caret. One
that deletes or replaces does nothing, so it never takes the app's
text.

The field's report stays the base for the next key until the field
takes the app's reply. An echo no longer ends that state. The repro
test now adds the Return's line and keeps `b`.

The every-order fuzz runs 2,000 rounds with in-flight deletes. It
models the field taking a write and reporting the app's caret. Keys in
flight land up to 200 ms late. The operator's keys come 100 ms or more
after the take. It checks four rules:

- A key in flight adds what it typed.
- A key in flight removes no line the app wrote.
- A key on the shown text stands exactly.
- Only a Return adds a line.

It passed on ten seeds here. A dropped delete in flight counts as kept.
Picks and session bumps stay out of the fuzz. Unit tests cover them.

Two: `use-journal-writing.ts` keeps a session whose save failed after
the page moved on. The toast's retry saves it first. The next save
that lands saves it too, so a cleared toast loses nothing.

Three: a line another app deleted leaves the field. That holds when
the session changed nothing since its last save. A session with a save
in flight or failed never counts, since its note may show a rollback.
`pruned` does the work, and the screen calls it on each read. A
session with typing keeps the line until it closes, and its save keeps
the delete.

The ADR names two limits. A JS stall over 250 ms can misread a key in
flight. A report from the older text that hits the app's caret can too.
No device proof ran here. The emulator journey needs athena.
