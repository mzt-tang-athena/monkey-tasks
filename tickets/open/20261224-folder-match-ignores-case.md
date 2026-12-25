---
title: Folder lookup ignores case on a case-insensitive provider
created: 2026-12-24
priority: normal
assignee:
pr:
depends: []
---

## Spec

`ensureFolder` in `app/src/lib/vault/folders.ts` matches an existing
folder by exact name. On a case-insensitive provider with `journal/`
already present, asking for `Journal` finds no match. `makeFolder`
then returns the existing `journal`, the name check sees a different
name, and `ensureFolder` throws `FolderNameError`. The app writes
nothing, but the throw repeats on every ask, so it cannot reach the folder.

The reader and the writer need one shared case-insensitive folder
match. A lookup for `Journal` should find `journal/`, and both sides
should then agree on which folder holds the notes.

Record in the PR which spelling wins when two folders differ only by
case on a case-sensitive provider.

## Acceptance

- [ ] On a memory adapter with a case-insensitive `nameKey` and
      `journal/` present, asking for `Journal` reuses `journal/`.
- [ ] The journal, daily, inbox and capture readers and writers share
      one match, so a write lands where the reader looks.
- [ ] A case-sensitive provider keeps `Journal` and `journal` apart.
- [ ] `folders.test.ts` covers both provider kinds.

## Outcome

(filled in before moving to done/)
