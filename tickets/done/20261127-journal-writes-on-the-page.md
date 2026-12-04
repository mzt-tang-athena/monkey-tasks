---
title: The Journal writes on the page
created: 2026-11-27
priority: normal
assignee: omp
pr: 274
depends: [20261126-journal-tap-to-write]
---

## Spec

Build the writing half of ADR `20261127-journal-tap-to-write`.

- A tap on the blank rules opens a new bottom line.
- The rail shows the live clock until the first keystroke fixes it.
- Return adds a bullet under the same time, and saves the line.
- The keyboard going down ends the session and saves the rest.
- A tap on an older line edits it in place.
- Emptying a line deletes it. An empty block loses its time.
- Writes rewrite only the touched lines. The change check guards them.
- The sheet, the Food chip and the bar's sheet clock go away.
- On a day with no blocks, "Tap to write" replaces "Nothing written
  yet today." Update `e2e/specs/journal.spec.ts` to match.
- Update every README line that says the journal appends: the
  Journal section, the tab summary and the vault paragraph. It now
  rewrites lines.

`planAppend` grows into a line edit plan. Test every edit rule as pure
functions in `lib/journal/format.ts` first.

## Acceptance

- [x] Tap, type, Return, keyboard down: one block lands.
- [x] A tap with no typing writes nothing.
- [x] Editing and emptying an older line rewrite only that line.
- [x] A note changed in Obsidian stops the write and keeps the text.
- [x] Emulator frames with the real keyboard up.

## Outcome

Shipped in #274. The Journal tab is a page you write on. A tap opens a
bottom line under a live clock, and the first keystroke fixes the time.
Return saves a line, and the keyboard going down saves the rest. A tap
on an old line edits its block in place. Emptying a line deletes it, and
an emptied block loses its time line. The sheet, the Food chip and the
Send button go away.

Writes go through `planEdit`, so only the touched lines change. A note
changed in Obsidian stops the write and keeps the text. A retry merges
the session's own change into the note as it now reads.

Proof: `app/e2e/specs/journal.spec.ts` in both motion modes, and
`journeys/android-journal-write.sh` on the emulator, which reads the
daily note after every write. Evidence in
`~/code/monkey-tasks/worktrees/evidence-journal-write/`.
