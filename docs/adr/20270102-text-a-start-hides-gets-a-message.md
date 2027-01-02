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

**A draft has one of three places, and each has one author.**

| Place    | Where the text is     | Who sets it                     |
| -------- | --------------------- | ------------------------------- |
| `open`   | on a sheet or a page  | a key, or a second on screen    |
| `hidden` | off screen            | the app, at a start             |
| `closed` | off screen            | the user, by Close or Dismiss   |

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

**Closed text stays quiet.** The user put it away, so no start opens it
or names it. Add and the note still show it.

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

## Consequences

Each new way to take text off screen has to pick `hidden` or `closed`.
Picking `hidden` is enough to get the message.

The update to 1.6.0 can name text that the user closed in an older
version.

An older version reads `hidden` and `closed` as not open. It keeps the
text.

A task's draft has no `closed` place. Closing its sheet saves the text.
Its message offers Discard in place of Dismiss.

A draft of another vault folder still waits for that folder without a
word. A start that cannot write the file leaves the draft `open`, and the
next start tries again.
