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

**No save takes text out on a guess.** An edit or a deletion
removes a line, and another device can put that line back before the
next start. The file holds two facts to prevent that. One is the note as the
line knew it. The other is what the app learned of the last save.

| The last save | The start |
|---|---|
| Landed, or the note shows its result | The file goes. |
| Never ran, or the app read that it did not land | Saves without a question, when it still finds the block. |
| The app died before it knew | Asks. |
| Any, once the line found its block gone | Asks. |

A line that failed follows the same table when the app sends it again
on its own. Only a tap on Retry skips the question.

A note alone cannot tell a save that never landed from one that another
device undid. The two read the same, byte for byte.

The app finds the block by its text and its neighbours. Both neighbours
in place settle it. One can settle it too, under two conditions. The note
holds one copy of the block. The new neighbour shares no line and no time
with it. The rest of the note can change without a question.

**The question names the line.** The toast says what you deleted or
wrote, and Retry applies it. Dismiss drops a deletion for good. It
leaves an edit waiting, because that text exists nowhere else.

**A save that only adds text never asks for this reason.** It removes
nothing. A brand-new line still lands without a question.

**A save needs one good read of the note.** A read can fail at the
start. The line then waits, and nothing plans on an empty page.

**A line belongs to its vault folder.** A new folder takes the lines of
the old one off the page. Their files wait for that folder.

**One page owns the kept lines.** The page mounted last writes them, and
an older one in the same process stops. Two pages never save one line.

We rejected these options:

- The whole note as the test. LiveSync changes other lines all day, so
  nearly every start would ask.
- Both neighbours, always. The app would ask after each line another
  device adds below yours. The rule still fails when a device puts the
  same text back in the same place.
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
sync model checks the same rule in `NoteSync.tla`. `KeptChange.tla` and
`use-journal-writing.outside.test.tsx` check what another device does
between the kill and the next start.

Each key now writes a small file before the next frame. The file also
holds the address of the block it edits, which quotes the day's note. A
note of 2,200 characters makes a file of about 3,500.

One case still brings a new line back or doubles it, and says nothing.
The app dies after the note write and before the file goes. Another
device then deletes that line, gives it another time, or merges it into
another block. The app sees no trace of the save and writes the line
again. We accept that, because the other choice loses a new line.

One case still takes out text of another device. The app never saved the
change. The device rewords and moves the block, then puts the old text
back in the same place. The note reads as if a line joined below. The
model keeps that path as
`finding-old-text-back-beside-a-rewritten-block`.

The app sometimes asks with no other writer. A kill in the middle of a
save hides its result, so an edit or a deletion then asks.

A file the app cannot read stays in the folder and leaves a breadcrumb.
