---
title: Journal and Inbox folder create checks its name
created: 2026-12-21
priority: high
assignee: work-laptop
pr: 364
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

- [x] A test where an outside writer makes the folder first passes.
- [x] No write lands in a folder named `Journal (1)` or `Inbox (1)`.
- [x] `docs/reference/write-paths.md` lists folder create and its guard.

## Outcome

- `ensureFolder` in `app/src/lib/vault/folders.ts` now makes every
  folder the app makes. That is Journal, Daily, Inbox and the capture
  folder Tasks, which had the same bug. `makeFolder` returns
  `{ uri, name }`, as `create` does. The name the provider gave is
  never guessed.
- On a rename it removes its own empty copy and uses the folder with
  the asked name. With no such folder, or files in the copy, it throws
  `FolderNameError`. Nothing writes into the renamed folder.
- It refuses a name a provider may rewrite. `write-paths.md` lists
  which names.
- The memory adapter takes a `nameKey` option. A test uses it to clash
  names as a case-insensitive or normalising provider does.
- The tests run the real `editNote`, `createInboxNote` and
  `captureFolder` in the lane. Without the fix they write
  `Journal (1)/Daily`, `Journal/Daily (1)`, `Inbox (1)` and
  `Tasks (1)`. A matrix covers four provider kinds, case, NFC and NFD,
  trailing dot and space, reserved names and slashes.
