# 0027. A recurring occurrence is an immutable note

- **Status:** accepted
- **Date:** 2026-10-24

## Context

A tick on a recurring task moved its due date forward. Todoist, TickTick
and Microsoft To Do work that way: one live task, history kept
elsewhere. Google Tasks, Obsidian Tasks and Things 3 create a new
occurrence and keep the completed one. Google's help states that the
next instance appears in the task list on its due date.

The vault has one file per task and no stable id. Two occurrences
cannot share a file name, and Obsidian resolves links by name.

## Decision

A completed occurrence is never rewritten. The tick writes
`completed` on that note and leaves its due date alone. A new note
holds the next occurrence.

The new note takes the name `<title> <YYYY-MM-DD>.md`, carries
`title: <display name>`, and carries
`recurrence previous: "[[<completed note>]]"`. The date comes from the
original schedule, not the completion day. The new note copies the
body, lists and reminders.

The Lists screen hides a note that has `recurrence previous` and a due
date after today. The planner shows it, because the planner is the
calendar surface. The app derives the rule on read, so no hidden flag and
no background job.

We rejected a UUID property. It does not fix the file name, and
Obsidian cannot resolve it to a file.

## Consequences

A completion is two file writes: create the new note, then complete the
old one. If the second fails, we delete the new note. If the delete
also fails, two open occurrences remain, and the repair block shows
them. A failure can leave a visible duplicate, never a lost series.

Unticking clears `completed` first. If the new note is still the text
we created, we delete it. If an edit or a completion changed it, we leave both
and say so.

The editor shows `title` when present. Renaming a titled note changes
the title, not the file, because the file name is an address.

A series has no id. Its occurrences form a chain, so grouping the
whole series means walking `recurrence previous`. We accept that until
a feature needs more.

## Amendment, 2026-12-28: the app remembers the note it made

An untick worked out the next note again from the completed one, then
compared the two. A new name on the completed note made them differ. The
next note then stayed, and the app said that somebody edited it. A tick
on a dropped quest looked for a file name that the drop never used. It
made a second open note.

**The link finds the next note.** The tick and the untick both look for a
note whose link names the task. They also try the file name the tick would
use. Last come the notes this device remembers. A press with
no screen has no rows, so it relies on those two. An open next note means
the tick makes none.

**The app keeps the text it wrote.** The text of each next note goes in
the app's folder, for the last 100 notes. An untick compares the next note with it. The text follows a tick or an
untick of the next note itself, because that is the app's own write.

| The next note | The untick |
| --- | --- |
| Holds the text the app wrote | Deletes it |
| Holds anything else | Keeps both, and names the edit |
| Has an end already | Keeps both, and says so |
| Has no kept text, and matches the task | Deletes it |
| Has no kept text, and differs | Keeps both, and names a possible edit |
| Belongs to a task that no longer repeats | Keeps both, and says so |

A place in the list and the link itself do not count as edits. A property
that the app does not know does. The app used to delete a next note that
held one.

**A note that a next note names keeps its file name.** A rename in the app
sets its `title` instead. An untitled note got a new file before, and the
link pointed at nothing.

We rejected three other signs:

- **A property in the note.** Every device would see it, but it adds a key
  to the vault that only this app reads. ADR
  `20261214-tasks-live-in-sqlite` replaces these files.
- **The file's date.** LiveSync and SAF both change it with no edit.
- **A looser comparison.** It would delete a next note whose name or list
  a person changed.

What stays open:

- The kept text is on one device. An untick on another one compares with
  the task, as before. A renamed task then keeps both notes.
- A rename outside the app that leaves the link behind breaks the lookup.
  The untick names a note made in the same minute and keeps both. A tick
  can still make a second note.
