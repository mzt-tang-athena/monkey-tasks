---
title: A renamed task gets its file name back
created: 2026-12-28
priority: low
assignee: unassigned
pr:
depends: [20261228-a-renamed-repeat-keeps-one-open-note]
---

## Spec

The PR 403 review left these. None of them loses a note or an edit.

**An untitled task keeps its old file name for good.** Rename a done
repeat while its next note exists. The file keeps its name, so the link
holds, and the note gets a `title`. An untick then deletes the next note.
Nothing names the file any more, but it keeps the old name. Obsidian shows
that old name.

**Some rules have no test that fails without them:**

- The four conditions in `strayNextOf` and the row names it reads. They
  only choose a notice.
- The `normalize("NFC")` calls in `next-notes.ts`. Without them an accented
  name leaves an extra note.
- `endedAt(task) ?? at` in `expectedNext`.
- `kind` in `KEYS_THE_TICK_WRITES` in `spawn.ts`.

## Acceptance

- [ ] A renamed task gets a file name that matches once no note names it.
- [ ] Each rule above has a test that fails without it, or goes.

## Outcome
