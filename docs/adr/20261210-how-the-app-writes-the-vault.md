# How the app writes the vault

**Status:** accepted

**Date:** 2026-12-10

## Context

The app writes notes straight into the vault folder (ADR 0002).
Obsidian runs on the same phone, with Self-hosted LiveSync. LiveSync
copies each note to the CouchDB server on athena, and from there to
the other devices. Two programs then write the same files on the phone.

The operator finds the app's writes error prone. Each feature grew
its own rules: the tick, the reminder buttons, the Journal, drops and
the editor. `docs/write-paths.md` maps every write as it stands today.

### What LiveSync does with a file the app wrote

We read LiveSync 1.0.54's source and the server's setup. We did not
test it on the phone.

**It notices late.** LiveSync sees a file change only through
Obsidian. On Android that is the next time Obsidian starts, or a
manual scan. A write made while Obsidian sits closed waits.

**It merges, or asks.** When two devices change one note, LiveSync
keeps both versions. It merges them line by line when the changes
do not touch the same lines. When they do, it shows a dialog, and
the note waits for a person. It makes no conflict copy.

**It trusts the file.** A file that differs from what LiveSync
last wrote counts as a new edit. LiveSync never asks what the
writer read first.

**A stale write wins.** Say LiveSync puts a desktop change into
the file. Then the app writes text built from an older read. The
old text becomes the newest version, with no conflict and no
dialog. The note loses the desktop change.

**A file's time means little.** LiveSync rounds file times to two
seconds, and it treats any change as an edit. The time cannot tell
the app whether a file moved under it.

`docs/livesync.md` holds the details and the source files.

### What went wrong before

We found 26 past write bugs in the tickets and the fixes. Four
causes account for 17 of them:

**A write from an old read** (5 bugs). Old text landed over a newer
change.

**A lossy round trip** (5 bugs). A save changed bytes nobody edited,
such as a quote that gained a backslash.

**The screen and the file disagreed** (4 bugs). A tick or a drag
landed in the wrong order.

**One action ran twice** (3 bugs). A repeating tick made a second
next note. A Journal line landed twice.

Only one bug came from another app writing at the same time. Obsidian
edited a Journal line while the operator typed.

### What the app gets right, and what it lacks

Most writes already read the note fresh. They change only the lines
they touch, and many check the text before they write. What the app
lacks is one shape that every write shares. Three gaps remain:

**A write is a step.** It names no end state. A tick says "flip
it". Ten fast taps make ten writes. A repeating task makes and
deletes its next note on each pair of taps.

**Two queues write notes.** In-app writes share one queue. Reminder
buttons, the Snooze sheet and the failure Retry use another. Only
the text check stands between them.

**A queued write lives in memory.** A button press holds its
notification until the whole write ends. The write is the only
record of the press. A killed app loses what waited.

## Decision

The app writes **intents into one outbox**, and one writer applies
them to the notes.

```mermaid
flowchart LR
  tap[Tap] --> ob[Outbox in app storage]
  button[Reminder button] --> ob
  journal[Journal line] --> ob
  ob --> w[One writer]
  w -->|read, patch lines, check, write| note[Note file]
  note --> ls[LiveSync, when Obsidian runs]
```

**An intent is an end state.** "This task: done", "due: Friday",
"this block holds these lines". Never "flip it", and never "write
this whole text".

**One outbox.** It lives in the app's own folder, not in the vault.
The app and the reminder buttons both add to it. Adding skips SAF.
It writes one small file in the app's folder.

**A newer intent replaces an older one.** Two intents for one field
of one note keep only the last. Ten taps leave one intent. When it
matches the note, the writer writes nothing.

**One writer.** It takes one note at a time. It reads the file,
applies that note's intents as line patches, checks the file again,
and writes once. A file that changed means read and apply again, up
to three times.

**An intent that already holds writes nothing.** A retry, a replayed
button and a second tap are all safe.

**The writer looks on disk before a side effect.** It looks for a
repeat's next note by its `recurrence previous` link first.

**The app never writes a whole note from memory.** Only a new note
and a restored note get whole text. The editor keeps its text check
for the body. A body has no smaller field.

**The outbox survives a kill.** A button press saves its intent and
clears the notification. The writer runs after. An intent a killed
process left runs on the next start.

**The screen shows the last read plus the waiting intents.** That
is what the optimistic step does today.

The pick needs no product call. Every visible rule stays.

## Options we weighed

Each row says what the model would have stopped and what it costs.
It also says how it meets LiveSync, and how far it sits from today's
code.

| Model | Stops | Cost | With LiveSync | Distance |
| --- | --- | --- | --- | --- |
| 1. Queue per note | double runs | a queue | no change | medium |
| 2. Replayed log | double runs, kills | replay rules | log does not sync | far |
| 3. Read, check, retry | old reads | small | stops old writes | near |
| 4. CouchDB direct | LiveSync's late pickup | a sync client | Obsidian still writes | farthest |
| 5. Patch own fields | clobbered lines | small | small merges | near |
| **Intents in an outbox** | old reads, double runs, kills | one module | small, fresh writes | medium |

**1. One write queue per note, with steps.** Per-note queues order
the writes to one note. They do not stop ten taps from making ten
writes, so a repeat still makes and deletes notes. ADR 0037 already
rejected per-note queues: a tick and a drop touch more than one note.
Offline it behaves as today. We keep one writer instead.

**2. An operation log that replays onto the note.** A log in the vault
would sync, but Obsidian and the desktop cannot read it. A log in the
app's folder is our outbox. Replay adds rules for order and for notes
that changed, and the note stays the truth anyway. We keep the outbox
and drop the replay.

**3. Read, merge and check each write, with retry.** Most of this is
already there in `writeNoteIfUnchanged`. It stops a write from an old
read, which is LiveSync's one blind spot. A retry only works when the
writer can plan the write again on new text. "Flip it" cannot. This
model is one part of the pick.

**4. Talk to the LiveSync database.** It would fix the late pickup.
The app would become a second LiveSync client. It must speak CouchDB
replication, LiveSync's chunks and its end-to-end encryption, and
work offline. Obsidian on the same phone would still write the file
from the database. Two programs would still write one file. ADR
0002 rejected this for the same cost.

**5. The app owns its fields and patches them.** The task writes
already patch single frontmatter lines. Small patches give LiveSync's
line merge its best chance. On its own, this leaves the two queues,
the double runs and the lost presses.

## Consequences

- One write path to learn and test. A new feature adds an intent
  kind, not a new set of rules.
- Lossy round trips stay the parser's job, with its own tests.
- Fast taps end in one write, or none.
- A reminder button can clear its notification at once.
- The app never writes from an old read. LiveSync's blind spot
  stays closed, apart from the gap below.
- Each write is a small line change. When LiveSync later meets a
  change from another device, its merge most likely succeeds.
- A write still waits for Obsidian to start before it syncs. This
  record does not change that.
- The outbox is a new file with its own format and tests. The failure
  list reads from the outbox, not from TanStack's mutation cache.
- SAF has no atomic write, so a short gap stays between the check and
  the write. The app's write buries a LiveSync write that lands in
  the gap. The gap is one read long.

The phone's LiveSync settings matter, and we could not read them.
Two of them would change the picture:

- `resolveConflictsByNewerFile` on lets the newer file win a
  conflict, so one side's change goes without a word.
- `writeDocumentsIfConflicted` on lets the database's pick overwrite
  the file while a conflict waits.

Both are off by default. The operator should keep them off.

The work runs in four steps, in order. Each names the tickets it
unblocks.

| Step | Ticket | Unblocks |
| --- | --- | --- |
| 1 | `20261210-one-outbox-for-vault-writes` | fast taps, buttons |
| 2 | `20261210-reminder-buttons-feel-instant` | none |
| 3 | `20261210-every-task-write-uses-the-outbox` | step 4 |
| 4 | `20261210-journal-saves-use-the-outbox` | none |

- Step 1 builds the outbox, the writer and the tick intent. It
  unblocks `20261210-fast-taps-on-a-tick` and step 2.
- Step 2 moves the buttons, the Snooze sheet and Retry onto the
  outbox. The alarm chain stops writing notes.
- Step 3 moves the other task writes and deletes the vault queue.
  `0065-list-menu-actions` and `20261130-app-repeats-on-series` write
  many notes, so they should land after it, as intents.
- Step 4 moves Journal saves. Its stop rule for a block that another
  app changed stays.
