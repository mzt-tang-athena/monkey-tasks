---
title: Journal and Inbox folder create checks its name
created: 2026-12-21
priority: high
assignee: work-laptop
pr:
depends: []
---

## Spec

`makeFolder` in `app/src/lib/journal/daily-note.ts:64-69` and
`app/src/lib/inbox-notes/read-inbox.ts:59-66` never checks the name
the provider gave the folder.

If Obsidian or LiveSync makes `Journal/` or `Inbox/` first, the
provider renames ours to `Journal (1)`. Entries then go into
`Journal (1)/Daily`, which the reader never opens. The entries look
lost.

The fake SAF and the memory adapter already rename a taken folder
the way the provider does.

- Reuse a folder that exists instead of making one.
- After a create, compare the returned name with the asked name.
  On a rename, remove our copy and use the winner.
- Never write into a renamed folder.

## Acceptance

- [ ] A test where an outside writer makes the folder first passes.
- [ ] No write lands in a folder named `Journal (1)` or `Inbox (1)`.
- [ ] `docs/reference/write-paths.md` lists folder create and its guard.

## Outcome
