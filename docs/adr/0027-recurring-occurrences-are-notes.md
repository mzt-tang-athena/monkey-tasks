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

## Amendment, 2026-12-28: a next note needs proof

An untick worked out the next note again from the completed one, then
compared the two. A new name on the completed note made them differ. The
next note then stayed, and the app said that somebody edited it. A tick
on a dropped quest looked for a file name that the drop never used. It
made a second open note.

The link alone cannot repair that. A link holds a bare name, and names come
back. A user can clear a done `Call` and add another. `Dock/` and `Tasks/`
can each hold a `Call`. A lookup by name gives one task the next note of
another, and an untick then deletes it.

**A next note counts only with proof that a tick of this task made it.**
Its link must name the task, in the same folder. The note then needs one of
these:

| Proof | What it checks |
| --- | --- |
| This device's record | It names the `created` stamps of both notes |
| The tick's own stamps, on a done task | The next note's `created` is within a minute after `completed` |
| The text, on a task not yet done | A note newer than the task holds what this tick would write |

The last two also need the exact file name that a tick gives. The stamps
prove nothing when a second note has them too, such as a copy.

**In doubt, an extra note stays.** A tick with no proven next note makes
one. An untick deletes at most one note, and only a proven one.

| The next note | The untick |
| --- | --- |
| Proven, and holds what the app wrote | Deletes it |
| Proven, and holds anything else | Keeps both, and names the edit |
| Proven, and has an end already | Keeps both, and says so |
| Proven, on a task that no longer repeats | Keeps both, and says so |
| Not proven, or two that could be it | Keeps them all, and says so |

A place in the list, the link and `created` do not count as edits. A
property that the app does not know does. The app used to delete a next
note that held one.

**The record holds a hash, not the text.** `made-notes.ts` keeps one small
file for each of the last 100 next notes. It has both addresses, both
`created` stamps and a hash. The hash follows a tick or an untick of the
next note itself, because that is the app's own write. A delete, a clear
or a new file name in the app ends the record. One that no longer matches
the stamps counts as none.

**A note that a next note names keeps its file name.** A rename in the app
sets its `title` instead. An untitled note got a new file before, and the
link pointed at nothing.

We rejected these other signs:

- **The link, or the file name.** Both only prove a name.
- **A property in the note.** Every device would see it, but it adds a key
  to the vault that only this app reads. ADR
  `20261214-tasks-live-in-sqlite` replaces these files.
- **The file's date.** LiveSync and SAF both change it with no edit.
- **A looser comparison.** It would delete a next note whose name or list
  a person changed.

What stays open. Each case leaves an extra note and loses nothing:

- The record is on one device. On another one, a renamed task keeps both
  notes, and so does one ticked after Didn't do.
- A next note that a person gives another file name stays on an untick.
- A rename outside the app that leaves the link behind breaks the lookup.
  The untick names a note made in the same minute. A tick can still make a
  second note.

One case can still leave a note short. An older task can take the file name
of a cleared one, with the same title, date, rule and text. On a device with
no record, its tick then takes over the old open note. The app deletes
nothing, and the two notes would hold the same text.
