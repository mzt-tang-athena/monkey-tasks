---
title: Task copy says the app holds the task, not a note
created: 2026-12-16
priority: normal
assignee: omp
pr: 329
depends: []
---

## Spec
1.6.0 keeps tasks, lists, deeds, quests and series in the app's
database. Some user-visible text still says a note, a file or the
vault holds them. Sweep `app/src` and fix each line in plain words.
Journal and Inbox copy stays, and so does the vault folder setting
they need.

Also fix two nits in `android-release-smoke.sh`:
- `db_query` merged stderr into its value, so a sqlite3 error read as
  a non-empty `completed` and gave a false pass.
- The tombstone check picked the Groceries row by name. It now reads
  the id captured at the tick.

## Acceptance
- [x] No task, list, deed, quest or series text names a note, a file or the vault as its store
- [x] Unit tests and web e2e specs assert the new words
- [x] The smoke script keeps stderr out of a query value and checks the ticked row by id
- [x] A changelog line sits under the unreleased 1.6.0 section

## Outcome
Swept every user-visible string in `app/src` for tasks, lists, deeds,
quests and series. Eight changed, one warning went. Journal and Inbox
copy and the Vault folder setting stay as they were.

| Where | Old | New |
| --- | --- | --- |
| Clear completed sheet, one | This removes its note from the vault. | This deletes it from your tasks. |
| Clear completed sheet, many | This removes their notes from the vault. | This deletes them from your tasks. |
| Editor, write failed: changed | The note changed on disk. Retry writes this change onto it. | The task changed since you opened it. Retry writes this change onto it. |
| Editor, write failed: gone | The task is no longer in the vault. | The task is no longer here. |
| Editor, write failed: other | The file did not change. Retry writes it again. | The task did not save. Retry writes it again. |
| Task route, loading | Loading note... | Loading task... |
| Task route, missing | That note is no longer here. | That task is no longer here. |
| Needs repair banner, row name | `Garden.md` | `Garden` |
| Store error on an unreadable row | `Garden has no readable frontmatter` | `Garden could not be read as a task` |
| Vault prompt default hint (no caller shows it) | Pick the Obsidian vault to use this app with real tasks. | Pick the Obsidian vault folder. |
| Rename alert title | Rename changes the note file | removed |
| Rename alert body | Obsidian sees a delete and a create, so links to the old name will not follow. | removed |

The rename alert went. A rename on the database sets the `title`
cell and keeps the row, so no file changes name. The e2e spec
`the editor writes a new name when the sheet closes` proves it.

Left as is, on purpose:
- `This note is not a task, so it opens read-only.` The read-only viewer
  shows a row that is not work. It names no store.
- `Reload vault`. It rereads every query, and Journal and Inbox still
  read the vault.
- The Settings `Vault folder` row. Journal and Inbox need it.
- Gallery demo banners, which are the dev screen's sample text.

Tests moved to the new words in `lists-toolbar.test.tsx`,
`task-editor-provider.test.tsx`, `one-lane-press.test.tsx`,
`task-editor-screen.test.tsx` and `e2e/specs/fold.spec.ts`.

Smoke script `android-release-smoke.sh`:
- `db_query` keeps stderr out of its value and fails on a nonzero
  `sqlite3` exit. An error string can no longer read as `completed`.
- The tick step captures the ticked row id. The tombstone check reads
  `deleted` for that id, not the newest Groceries row by name.
- No seed db and no host `sqlite3` exist here, so no emulator rerun.
  The changed lines ran against a stand-in db with a fake `adb`, python
  `sqlite3` under it. Log: `worktrees/evidence-copy-sweep/prove.log`.
  It shows the id check reads 0 then 1, and an error gives rc 1 with an
  empty value.
