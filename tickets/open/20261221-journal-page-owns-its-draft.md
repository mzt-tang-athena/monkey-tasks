---
title: The Journal page owns its draft
created: 2026-12-21
priority: normal
assignee:
pr:
depends: [20261208-journal-keys-in-flight-of-a-write, 20261208-journal-duplicate-bullet-bytes, 20261221-one-note-edit-primitive]
---

## Spec

One day's text has three owners: the query cache, the editor session
in `lib/journal/writing.ts` and the file.

- `use-journal-writing.ts` sets the cache, then saves.
- `use-save-journal.ts` skips the cache update while other writes
  wait, so the cache runs ahead of the file.
- A failed save re-reads without awaiting it. A retry can plan
  against the old copy.

Each race got its own patch. Examples: the 250 ms key window, pruned
sessions, and the rule that a retry saves first.

- Make the page session the one owner of the draft.
- The cache follows the file through the note edit's result, and
  never runs ahead of it.
- Await the re-read before a retry.
- Remove any timing window the new model makes unneeded.

## Acceptance

- [ ] The cache never holds text the file has not taken.
- [ ] A retry after a failure plans against the fresh file.
- [ ] The Journal fuzz passes with the real hook, cache and lane.
- [ ] The Outcome names each timing window it removed.

## Outcome
