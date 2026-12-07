---
title: The Journal's @ finds a reference, and food comes from it
created: 2026-11-27
priority: normal
assignee: omp
pr: 279
depends: [20261127-journal-writes-on-the-page]
---

## Spec

Build the reference half of ADR `20261127-journal-tap-to-write`.

- `@` plus letters lists matching `References/` notes, five at most.
  Reuse `lib/references/search.ts`, so ingredients match too.
- A bare `@` lists references in name order. Today the search returns
  nothing for an empty query, so that case is new.
- A pick writes `[[name]]` in place of the typed text.
- No match keeps the text. The list never creates a note.
- A line that links a food reference gets `#food` on save.
- Add on this tab starts a session with `@` typed. That `@` counts
  as no typing: the time waits for the next letter, and a session
  holding only it writes nothing.
- New lines get no `Ate:`. Old `Ate` lines still show and count.

A reference is food when its `types` holds `[[recipes]]` or it has
a `food types` field, even an empty one. The operator picked this on
2026-12-03; see the ADR's amendment. Fix the sample vault's
`kind: "[[foods]]"` to match.

## Acceptance

- [x] `@oat` lists `oatmeal`; a pick writes `[[oatmeal]]`.
- [x] A line linking a food reference saves with `#food`.
- [x] A line with no food link saves with no tag.
- [x] Add opens a session with the list showing.
- [x] Add, then keyboard down with nothing typed, writes nothing.
- [x] Emulator frames of the list above the keyboard.

## Outcome

Shipped in #279. Typing `@` on the Journal lists the References
folder, five at most, by name or ingredient. A bare `@` lists the folder
in name order. A pick writes `[[name]]` in place of the typed text, and
no match keeps the text. Add starts a line with `@`; the bare `@` waits
for a letter and writes nothing. A line that links a food reference
saves with `#food`, and a line with no food link saves with no tag. The
sample references now use `kind: "[[references]]"`.

Proof: `app/e2e/specs/journal.spec.ts` in both motion modes, and
`journeys/android-journal-reference.sh` on the emulator, which reads the
daily note after each close. Frames in
`~/code/monkey-tasks/worktrees/evidence-journal-at/`.

Fix round, 2026-12-04. Typing straight after a pick used to reorder
the line. The field re-sent a caret that a keystroke had already
outrun. The caret now goes to the input once per move, and a
keystroke's render carries none. The journey types at 0.1 s per key
with no sleep around the pick. Ten runs in a row read a clean line.
A `[[Recipes]]` link counts as food, as Obsidian resolves it. A query
with no match keeps its text and makes no note.

Third fix round, 2026-12-04. A tap moved the field to another block.
The line count stayed on the block before it. One letter could save as
Return, and a real Return could wait for the close. A key could also
land on the old block's text. The field now maps each key onto the
text and caret it means to show, and counts Return against that. A
pick works through more than one fast key and in the middle of a line.
Two lines typed in one minute keep the order typed. A new line appends
its own block, instead of merging into a same-minute one. The journey
taps another block while a line is open, and picks mid-line. It types
at 0.1 s, with no sleep around input. Ten runs in a row passed.
