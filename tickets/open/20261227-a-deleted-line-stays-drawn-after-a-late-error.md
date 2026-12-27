---
title: A deleted line stays drawn after a late error
created: 2026-12-27
priority: low
assignee:
pr:
depends: []
---

## Spec

The Journal can draw a line that the note no longer holds. The work on
PR #389 found this, and main does the same.

1. Delete `9:00 / milk`. The write lands but reports an error.
2. The app reads the note, sees the block gone and shows no toast.
3. The page still draws `9:00 / milk` until the next read of the note.

`useSaveJournal` puts the old page back on an error. The read after the
error settles the session, but leaves that page alone.

ADR `20261127-journal-tap-to-write` says that read leaves the page alone
on purpose. Find out why before the change.

## Acceptance

- [ ] After the steps above, the page draws no `milk`. A test fails
      before the change.
- [ ] A line that waits for another save keeps its place on the page.

## Outcome
