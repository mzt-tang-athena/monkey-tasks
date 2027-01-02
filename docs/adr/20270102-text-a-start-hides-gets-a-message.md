# Text a start hides gets a message

- **Status:** accepted
- **Date:** 2027-01-02

## Context

A draft file said `open` or not. A start wrote "not open" before it drew
a sheet, so that a sheet that crashes the app opens once. The user wrote
"not open" too, by closing the Add sheet.

The two meant different things, and the file could not tell them apart.
A user typed a note on a task, and Android killed the app. A tap on a
reminder then opened another task, and that start marked the note closed.
Nothing named it again. An update that needs an uninstall deleted it. A
kill in the first second of a plain start hid the text in the same way.

## Decision

**A draft has one of four places, and each has one author.**

| Place    | Where the text is     | Who sets it                     |
| -------- | --------------------- | ------------------------------- |
| `open`   | on a sheet or a page  | a key, or a second on screen    |
| `hidden` | off screen            | the app, at a start             |
| `closed` | off screen            | the user, by Close or Dismiss   |
| `sent`   | on its way to a note  | the user, by Send or Retry      |

**A start hides every open draft first.** A plain start then opens the
newest one. The file stays `hidden` until the sheet has been up for a
second, or until the next key. A kill at any point before that leaves
`hidden`, so a sheet that crashes the app still opens once.

**Hidden text has a message.** It uses the queue of ADR
`20261229-one-queue-tells-every-failed-save`. One message shows at a
time and counts the others. It waits under an open sheet, so a tapped
reminder opens its own task first. Open shows the text in its field. The
words say that the text is not saved or not added yet. They do not say
that a save failed.

**Dismiss keeps hidden text, for every kind.** It marks the draft
`closed`. A task's message first had Discard there, which deleted the
text in one tap. Every other message has Dismiss in that spot. A user who
clears messages by habit would have lost a note.

**Closed text stays quiet, and shows where the user typed it.** No start
opens it or names it. Add shows a new task or a new note. An Inbox note
shows it on its own page. A task shows it in its name or its note once
the user opens the task. Closing that sheet saves it.

**A failed save keeps its Discard.** The change can be a date or a list,
and those have no draft file. After a Dismiss, nothing could show them
again once the app stops. ADR
`20261229-one-queue-tells-every-failed-save` has that rule. When the app
cannot find the task, the message keeps Copy text and Discard. That text
has no field left to wait in.

**A start asks the vault about a `sent` draft.** The app can die after
the note lands and before the draft file goes. The first version then
said "is not added yet" and offered Open. Send added the text twice. Now
the start says nothing until it has read the vault.

| The vault                  | What the start does                    |
| -------------------------- | -------------------------------------- |
| holds the note             | drops the draft                        |
| does not hold it           | says "is not added yet"                |
| cannot answer              | says that the text may not be there    |

**The note already carries its identity.** A task's `created` names a
second, and an Inbox note's file name holds the minute. Both now come
from the time of the send, which the draft keeps. The start looks for a
task with that second and that name. For an Inbox note it looks for that
file name and that text. Retry keeps the time of the first send. A `sent`
draft never comes back in its sheet, because the user had sent it.

**A file from an older version that is not open counts as hidden.** Its
author is unknown. We would rather name a text the user closed, once,
than hide one that the app closed. Dismiss ends that message for good.

**A start from a link tells too.** It once left the draft open and
unnamed until the next plain start.

We rejected these options:

- The sheet opens after the reminder's task closes. Closing one sheet
  would open another, and five drafts would open five sheets in a row.
- A start from a reminder leaves the draft open. The next plain start
  shows it, but until then nothing says that the text waits.
- A second flag beside `open`. Two flags allow four states, and one of
  them has no meaning.
- The draft's id in the note. The user would see a property that only the
  app reads, in every note from Add.
- The draft file goes before the app writes the note. A kill between the
  two would lose the text.

## Consequences

Each new way to take text off screen has to pick `hidden` or `closed`.
Picking `hidden` is enough to get the message.

The update to 1.6.0 can name text that the user closed in an older
version.

After a downgrade, no draft returns by itself. An older version looks for
`open: true`, so it reads every place as not open, `open` included. The
text stays. Add shows it, or its task, or its note.

Closing a task's sheet saves its text, so only Dismiss makes a task's
draft `closed`.

A note that changed before the next start can hide that it landed. A new
name or a new text from another device does that. A phone that moved to
another time zone does it too. The message then asks about text that the
vault holds. We accept that, because the other error deletes text.

A draft from an older version has no `sent`. If that version died in the
middle of a send, the new one can still offer the text again.

A draft of another vault folder still waits for that folder without a
word. A start that cannot write the file leaves the draft `open`, and the
next start tries again.
