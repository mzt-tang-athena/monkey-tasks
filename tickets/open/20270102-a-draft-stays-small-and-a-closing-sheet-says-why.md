---
title: A draft stays small, and a closing sheet says why
created: 2027-01-02
priority: low
assignee:
pr:
depends: [20261229-an-open-sheet-leaves-a-note-that-took-the-name]
---

## Spec
Two loose ends from PR 412. Both follow from how an open sheet keeps to
its own note.

**A draft keeps the full text of its neighbours.** A draft file holds
`beside`, the address and text of each task with the same `created`. The
app writes the whole file on each key press. That is 726 bytes as a
rule, because the app's own tasks name their second. With 500 tasks that
name one day, each key writes 288 KB. The cost on a phone is not
measured. `bornWith` in `app/src/lib/same-note.ts` builds the list, and
`sameNoteBetween` only compares its lines. Measure a phone first. Then
keep less, such as a hash for each line, or write the list once for each
draft.

**A sheet can close without a word.** When another note took the task's
name, the sheet closes. The app offers typed text and names an unsaved
date or list. With nothing typed it says nothing, so the sheet just goes.
`leaveTakenNames` in `app/src/features/task-editor/hooks/use-task-drafts.ts`
covers drafts only. Say in one short message why the sheet closed.

## Acceptance
- [ ] A phone trace shows what one key costs with 500 tasks of one day
- [ ] One key no longer rewrites the full text of other tasks
- [ ] A draft file from an older version still opens with its text
- [ ] A restart still tells an old task that took the name
- [ ] A sheet that closes with nothing typed says why, once
- [ ] A sheet that the user closes says nothing new

## Outcome
(filled in before moving to done/)
