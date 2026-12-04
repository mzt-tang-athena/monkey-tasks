# A deed shows on its day, and a tick writes its status

- **Status:** accepted
- **Date:** 2026-11-24

## Context

Contracts ADR `20261124-deeds-are-tasks-with-a-status` makes a deed a
task with a status. Its child ticket `20261124-app-reads-deeds-as-tasks`
gets deeds into the app. The board ticket `20261124-deed-board`
follows.

That ADR decides Main. It leaves five things to the app. Where does a
deed show beside the planner? What does a tick write on a deed? What
does an untick write? What does a recurring deed's next note hold?
What happens to a deed note with no status?

## Decision

- A deed shows in the planner, on its day, and rings its alarms. It
  never shows as a list row. Main and every list tab stay plain-task
  surfaces.
- A deed note with no status is a reference note. The app does not
  make it a row at all, so it shows nowhere and names nothing.
- A tick writes `completed` and `status: "[[done]]"` together, as the
  vocabulary says. An untick removes `completed` and writes
  `status: "[[backlog]]"`.
- A ticked deed's next recurring note is a plain task. It copies the
  due date, the rule and the list, and carries no status.
- The first app write of a deed note also writes the task kind. When
  the note has no `created` date, it writes one, because a task note
  needs it.

## Consequences

The 11 reference notes show nowhere until the vault tidy moves them to
`Notes/`. The app cannot open or edit them before that.

An untick cannot restore the status the deed held before the tick. The
note does not record it, and we added no field for it. Backlog is the
lowest claim, and the board's status picker sets the real value.

A deed that needs a list waits for the board. A list tab ignores it,
because one list is a plain-task bucket today.

No deed in the vault recurs today. A ticked deed's next note is a
plain task, so a series would lose the status. Copying the status
forward would keep it. It would also put a status on every later
note, before the board can change it. We wait for a deed that recurs.

## Amendment 2026-12-04: a deed keeps its kind

Contracts ADR `20261130-work-notes-name-their-kind` gives each work
kind its own schema. A deed now parses as `[[deeds]]`, not as a task,
and the app reads the kind instead of guessing from `status`.

- A deed note keeps its kind on every app write. The old rule that the
  first write turned it into a task no longer holds.
- The editor opens a task or a deed. Saving a deed keeps
  `kind: "[[deeds]]"` and writes its status.
- A note in `Deeds/` with no status still shows nowhere. The new
  schema calls it invalid, and the read drops it before any surface.
- "Didn't do" on a plain task still drops it. The note becomes a
  dropped deed, because only a deed may carry a status. It leaves the
  lists and shows under Dropped on the board, as before.

## Amendment 2026-12-04: a 1.4 deed still reads as a deed

The 1.4 app wrote `kind: "[[tasks]]"` onto every deed it ticked or
edited, and kept the status. The new schema calls that note invalid, so
the read dropped it and the deed left the Board. The operator's phone
runs 1.4.1, so a deed touched before 1.5 can carry that shape.

- A note in `Deeds/` with the task kind and a status is a deed. It
  shows on the Board as before.
- Its next app write puts `kind: "[[deeds]]"` back and changes no other
  line. A reminder button writes it the same way.
- A deed with a status but no `created` date keeps its row, and
  shows in Needs repair.
- A quest with no `due`, or a series with one, does the same.
- Only a note in `Deeds/` with no status at all is a reference note.
  The read still drops it before any surface.
- The heal goes when no 1.4 install remains. A vault check that finds
  no deed with the task kind and a status says when.
- An untick returns a deed to Active, not Backlog. The Decision above
  still says Backlog, and ADR `20261126-untick-returns-active` replaced
  that line.

## Amendment 2026-12-04: the heal reads the shape, not the folder

The move puts deeds in `Dock/`. The heal above keyed on `Deeds/`. A
deed the 1.4 app rewrote there would stop reading as a deed once the
move carried it into `Dock/`.

- A note that names the task kind and carries a status is a deed,
  wherever it lives. Only a deed has a status, so the shape alone says
  what the note is.
- Its next app write puts `kind: "[[deeds]]"` back and changes no other
  line. A reminder button and the editor write it the same way.
- The heal no longer asks which folder holds the note. The read of
  `Deeds/` keeps its reference-note rule: a note there with no status
  shows nowhere.
- The heal still goes when no 1.4 install remains.
