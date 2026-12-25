# Check the vault

This guide checks a vault's notes the way the app reads them.

## What the app reads

The app reads the work notes in `Dock/` (contracts ADR
`20261130-work-notes-name-their-kind`) and in the old `Tasks/`,
`Tasks/Lists/` and `Deeds/` folders. The operator dropped the move
into `Dock/` for tasks and deeds (ticket `20261130-vault-moves-to-dock`),
so the app reads both for good. A capture writes `Dock/` only when the
vault already has it, and `Tasks/` otherwise. A deed is a task with a status (contracts ADR
`20261124-deeds-are-tasks-with-a-status`). Deeds read with the task
schema: one query, one task type, one done rule. Main and the list
tabs show only the tasks with no status, so a deed never shows there.
The Board groups the deeds by status (ADR
`20261125-deed-board-is-the-kanban-list`). A
dated deed shows on its day in the planner and rings like any task. A
note in `Deeds/` with no status is a reference note and shows nowhere.

## Run the check

One command checks the notes against the schemas and checks every note
for a bare `[[wikilink]]`. It also compares the app's frontmatter parse
with `js-yaml`:

```bash
npm run vault:check -- /path/to/vault
```

It prints one line per finding, with the file and line. It exits 0
when the vault is clean, and 1 when it finds something. It exits 2
when it cannot read the path.

## What it finds

A bare link is a `[[link]]` value with no quotes. YAML reads it as a
list, and Obsidian writes the nested form back on the next edit. That
is how `Shop.md` lost its Focus list (ticket 0032). A parser
disagreement is a note where the app and `js-yaml` read the same text
differently, for example `- - Focus`. A note that `js-yaml` cannot
parse counts too. One example is a list indented with a tab. The app
reads it, but YAML forbids the tab (ADR 0029). The schema and parser
checks cover the three old folders. The wikilink check covers every
note, `Dock/` too.
