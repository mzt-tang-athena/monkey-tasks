---
title: A renamed repeat keeps one open note
created: 2026-12-28
priority: low
assignee: work-laptop
pr: 403
depends: []
---

## Spec

Two plain paths leave a repeating task with two open notes. Neither needs
another device. `main` has both today.

**An untick after a rename.** Tick a repeating task, rename the done note,
then untick it. `reopen` in `use-tick-task.ts` rebuilds the next note from
the renamed one and compares the two. The titles differ, so the next note
reads as edited and stays. The app then says that somebody edited the next
note, which is not true. A changed list, note or alert weight does the
same.

**A tick on a dropped task.** Press Didn't do on a repeating quest, open
it from the board and tap mark done. The press made the next note from
today, because a quest repeats from the day of the press. The dropped note
is a deed, so the tick counts from the old date. `findNextNote` looks for
another file name and makes a second note. A dropped task that gets a new
name before the tick does the same.

Both paths rebuild what the first action wrote from a note that has
changed since. ADR 0027 owns the rule for an untick. The next note already
names its source in `recurrence previous`, so a lookup by that link finds
it under any name. The untick also needs a sign that nobody edited the
next note, which does not come from the source.

## Acceptance

- [x] A rename and an untick leave one open note when nobody edited the
  next one.
- [x] A tick on a dropped quest makes no second next note.
- [x] An edited next note still stays, and the app says so.
- [x] `alsoSplitsOnMain` goes from `task-editor-drafts.test.tsx`, and its
  cases pass.

## Outcome

`next-notes.ts` finds the next note by its link, by the name a tick would
use, or by this device's record. `made-notes.ts` is that record. It keeps
the text of each next note the app wrote. An untick deletes a next note
only when it still holds that text. ADR 0027 has the rules.

A rename in the app gave an untitled note a new file, and broke the link.
A note that a next note names now keeps its file and gets a `title`.

`one-open-note.test.tsx` takes every order of up to four steps on four
kinds of repeat. It fails on 1630 of 6952 orders with the old code.

Two gaps stay. Both leave two notes and lose nothing:

- Another device has no record. An untick there compares with the task, so
  a renamed task keeps both notes.
- A rename outside the app can leave the link behind. The untick then names
  the likely next note and keeps both.
