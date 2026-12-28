---
title: A broken task database rebuilds itself
created: 2026-12-29
priority: normal
assignee:
pr:
depends: []
---

## Spec

Only the web build needs this. PR 405 stops a full disk from breaking the
task database. It cannot repair a file that an older version broke.

Such a file never syncs again. After each reload the sync card shows
`Error code 11: database disk image is malformed`. That tells the user
nothing they can act on. The task list still works, because it reads the
vault files.

Clearing the site's data and signing in again brings the tasks back. It
also throws away the drafts, unsaved journal lines, settings and sync
token that the browser keeps. The app should rebuild only the database.

### What happens to unsent edits

No screen writes task edits to this database yet. They go to the vault
files, so a rebuild loses none today. That changes with
`20261214-task-writes-on-the-db`. Finish this ticket first.

A Node test put unsent edits in a file and broke it with the storage
layer from `main`. It refused each file change in turn. 26 files broke:

- 5 still opened, and every unsent edit came back.
- 21 did not open. No query could read the edits, or any table.
- The text of the edits was still in the raw bytes of those 21.

Nobody has tried to rebuild an edit from the raw bytes. An edit also
needs its row, its column and its stamp.

## Acceptance

- [ ] The card says in plain words that the saved copy broke
- [ ] The app saves the unsent edits it can read
- [ ] It tells the user when it finds edits that it cannot read
- [ ] It keeps the broken file until the new one has synced
- [ ] It then rebuilds the database from the server
- [ ] Typed drafts, settings and the sync token stay
- [ ] A test breaks a file with unsent edits in it, both ways

## Outcome

(filled in before moving to done/)
