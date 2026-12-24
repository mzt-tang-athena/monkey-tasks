---
title: The torn note heal never drops a plan or clobbers an edit
created: 2026-12-25
priority: high
assignee: work-laptop
pr: 376
depends: []
---

## Spec

The laptop review of PR #368 found four gaps in `healTornNotes`
(`app/src/lib/vault/planned-writes.ts`). Each one can lose a line the
heal exists to keep.

1. **The heal deletes a plan file that will not read.** It treats a
   transient read error like bad JSON. The plan is the only record of
   the note's intended text, so the next start cannot heal it. Delete
   a plan only when it reads and its JSON is bad. Keep it on an IO
   error.
2. **The heal writes with no compare.** It reads the note, decides,
   then writes the plan. An outside edit that lands between the read
   and the write goes. Use the same compare and write as
   `writeNoteIfUnchanged`, or run the heal through it.
3. **`noteIsGone` compares uris exactly.** A provider can list the
   note under another spelling of the same uri. A note that exists
   then looks gone, so the heal drops its plan. Normalise both uris
   the way the SAF adapter does.
4. **The plan's move is not atomic.** `keepPlannedWrite` writes a
   temporary file, then `moveSync` with overwrite deletes the target
   and renames. A kill between the two loses only the plan, because
   the note is not cut yet. Confirm that holds after this change and
   record it in `docs/reference/write-paths.md`.

Review comment:
https://github.com/mzt-tang-athena/monkey-tasks/pull/368#issuecomment-8041749661

## Acceptance

- [x] A plan file whose read fails stays, and the next start heals
  its note. A plan with bad JSON still goes.
- [x] An edit between the heal's read and its write survives. The
  plan waits for the next start.
- [x] A note listed under another spelling of its uri keeps its plan
  when its read fails.
- [x] A kill during the plan's move leaves the note whole, and
  `write-paths.md` says why.
- [x] Each fix has a test on the fake SAF provider that fails
  before it. A mutation of the fix makes it fail again.
- [x] `NoteSync.tla` models the heal's read and write as two steps.
  A check fails with the old heal and passes with the new one. If no
  check can, the PR says why.

## Outcome

PR #376. `healTornNotes` in `planned-writes.ts` now:

- keeps a plan file it cannot read, and deletes one that is not JSON
- writes the plan with `writeNoteIfUnchanged`: an edit after its
  read stops the write, and the plan waits
- finds the note by its document id decoded and encoded again, as
  `parentUri` does: lowercase escapes and raw slashes match

`saf.test.ts` has a repro per gap on the fake SAF provider. Each
fails on main, and a mutation of each fix fails it again. A kill
during the plan's move still leaves the note whole and no plan.
`write-paths.md` says why.

`NoteSync.tla` now has the heal read, then check and write.
No check in this PR's configs tells it from a heal with no check.
Only a torn note has a plan, and only a split lane write tears one.
That split lane has the same check-write gap,
`finding-note-check-write-gap`. The PR has the run that shows both
heals give the same results. The model can still tell them apart:
`20261225-the-model-tells-a-checked-heal-apart` adds
`note-sync-heal-races-an-edit` and `mutant-blind-heal`, which do.

Proposed follow-up: `readTask` in `stores/tasks/alert-actions.ts`
matches a press's note by exact uri too.
