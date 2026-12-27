---
title: Retry of a lost edit leaves the old line
created: 2026-12-27
priority: normal
assignee:
pr:
depends: []
---

## Spec

Retry can write an edit beside the line it should replace. A fuzz run
for PR #389 found this. Main does the same.

1. The note holds `9:00 / milk`. Change the line to `oat milk`.
2. Before the save, another app moves the block to `9:30` and adds a
   block at the end of the note. The toast waits.
3. Tap Retry. The note now holds `9:30 / milk` and `9:00 / oat milk`,
   and the toast goes.

The app cannot find the block, so `asNewBlock` in
`app/src/lib/journal/writing.ts` writes the whole field as a new block.
A field with more than one line then writes its unchanged lines a second
time too. Tests in `use-journal-writing.vault.test.tsx` expect
the whole field, so this needs a decision first.

`againstTheNote` already tells which lines the note misses and which old
lines it still holds. One way is to write only the missing lines. The
toast can then name the old line, as it does for a deletion.

## Acceptance

- [ ] An ADR amendment says what Retry writes for a lost edit.
- [ ] After the steps above, the toast names `milk` or the note holds no
      `milk`. A test fails before the change.
- [ ] Retry writes no line the note already holds.

## Outcome
