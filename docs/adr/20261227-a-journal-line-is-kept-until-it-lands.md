# The app keeps a Journal line until it lands

- **Status:** accepted
- **Date:** 2026-12-27

## Context

The Journal kept an unsaved line in memory only. A save that failed left
its line under a toast. Dismiss the toast, close the app, and the line
went. Android can kill the app at any time, and the keys typed since
the last save went with it.

The app already keeps two things on disk. A planned write holds a note's
whole new text, so the next start can mend a torn note (ADR
`0045-saf-write-truncates`). A press file holds one reminder press until
it lands (ADR `20261210-how-the-app-writes-the-vault`).

## Decision

**The app keeps each unsaved line in its own file until the note holds
it.** The file sits in the app's folder, beside the press files, and
uses the same JSON store. It holds the vault root and the line's
session. That is its text, its day, its block and what its last save
tried to write.

**The app writes the file on each key.** A line typed and never saved is
as safe as one that failed. It writes the file again just before a save
writes the note. That copy holds the line as if the save had failed. The
Journal already knows how to look for a failed save in the note. A kill
during the save now reads the same way. When the app cannot write that
copy, the save stops before the note. The older copy stays. A planned
write follows the same rule.

**The file goes once the note holds the text.** It also goes when the
operator erases the line.

**A start hands every kept line to the save queue.** The queue reads the
note first, so it plans on what another app wrote meanwhile. It saves to
the day the line holds. The page draws a line of its own day while it
waits. A toast says when a line of another day lands. When a line waits,
the Journal tab mounts at the start. Nobody has to open it.

**An unclear note asks.** A kill can hide whether a line landed. Another
app can then rewrite its block, or a new block of the same minute. The
app does not guess. The line waits, and its toast offers Retry.

**A save needs one good read of the note.** A read can fail at the
start. The line then waits, and nothing plans on an empty page.

**A line belongs to its vault folder.** A new folder takes the lines of
the old one off the page. Their files wait for that folder.

**One page owns the kept lines.** The page mounted last writes them, and
an older one in the same process stops. Two pages never save one line.

We rejected these options:

- The planned write. It holds a whole note and goes once another app
  changes that note. A line must join the note as it now reads.
- One file for all lines. Each key would rewrite every line, and a torn
  file would lose them all.
- A write only on a failure. A kill gives no chance to write, and the
  keys since the last save are the likely loss.
- The task database. No screen reads it yet, and it holds task cells.

## Consequences

A kill at any step of a save loses nothing and doubles nothing.
`use-journal-writing.kept.test.tsx` kills the app at each step, and the
sync model checks the same rule in `NoteSync.tla`.

Each key now writes a small file before the next frame. The file also
holds the address of the block it edits, which quotes the day's note. A
note of 2,200 characters makes a file of about 3,500.

One case still brings a line back. The app dies after the note write and
before the file goes. Another app then deletes that line before the next
start. The app sees no trace of the save and writes the line again.

One case asks although no other app wrote. You erase a whole block and
type in its place during that save. The app dies once the deletion
lands. The next start finds no block, so the new text waits for Retry.

A file the app cannot read stays in the folder and leaves a breadcrumb.
