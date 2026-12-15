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

## Amendment, 2026-12-15: occurrences are rows

Tasks live in SQLite, so an occurrence is a row (ADR
`20261214-tasks-live-in-sqlite`).

- A tick writes the completed row and the next row in one transaction.
- The next row's id is contracts `nextRepeatId(parent id, next due)`.
  Two devices that tick one repeat for one due day make one row.
- The name `<title> <YYYY-MM-DD>` stays the row's `name`. The markdown
  copy reuses it, and a taken name takes a counter as before.
- Untick tombstones an unedited next row. A later write to it keeps it.
- The successor look by note name and the separate create-then-tick
  write go. Contracts `tickTask` and `untickTask` do the work.
- The app's spawn rules still supply the next row's cells. They stay
  in the app for now. Moving them to contracts is a later decision.
