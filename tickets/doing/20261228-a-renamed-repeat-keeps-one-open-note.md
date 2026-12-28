---
title: A renamed repeat keeps one open note
created: 2026-12-28
priority: low
assignee: work-laptop
pr:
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

- [ ] A rename and an untick leave one open note when nobody edited the
  next one.
- [ ] A tick on a dropped quest makes no second next note.
- [ ] An edited next note still stays, and the app says so.
- [ ] `alsoSplitsOnMain` goes from `task-editor-drafts.test.tsx`, and its
  cases pass.

## Outcome
