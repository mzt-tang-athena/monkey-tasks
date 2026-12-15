# The task store edits rows as note text

- **Status:** accepted
- **Date:** 2026-12-15
- **Amends:** 20261214-tasks-live-in-sqlite

## Context

The app has one set of rules for what a write does to a task. A tick
sets `completed`. A Didn't do sets a status. A reschedule moves the
due date, the rule and the ring. The editor rewrites a dozen
properties. Every rule works on note text.

The database store must give the same results. A second copy of each
rule, one that works on columns, would drift from the first.

## Decision

The database store renders a row to note text. It runs the old rule on
that text and maps the text back to a row. Then it writes the columns
that differ. The contracts mapping owns both directions. Its tests
prove the round trip loses nothing.

- **Compare like with like.** We map the text before the edit and the
  text after it through the same name lookup. A link that maps
  oddly cancels out. An edit writes only what it changed.
- **New row ids.** A new task takes the id of the path its markdown
  copy would have, such as `Tasks/Buy milk.md`. Two devices that
  capture one name make one row. A replayed sync push adds none.
  Calling `create` twice adds a `(1)` row.
  A live row may already hold that path after a rename. Then the new
  id takes a suffix.
- **A kind change replaces the row.** Contracts fixes a row's kind.
  The store writes a new row with the old cells and buries the old
  one. It points every link at the new id. All three steps share one
  transaction.
- **A drop is not a tick.** Contracts `tickTask` needs a `completed`
  date. A Didn't do sets a status. The store writes the next row
  itself, with the same id rule as `tickTask`.
- **Rename sets the title.** The `name` column stays the file name of
  the markdown copy.
- **Group writes share a transaction.** The driver gives one level of
  transaction. A small wrapper lets a write join the one around it.
  A reorder or a kind change then commits whole or not at all.

We rejected these:

- **Column rules beside the text rules.** That is two copies of every
  rule.
- **Random ids for new rows.** Two devices would make two rows with
  one name. The markdown copy could write only one of them.
- **Dropping the kind rule in contracts.** A kind decides which
  columns a row may hold. We keep the rule.

## Consequences

- Each write costs one render and two parses of one row. A load
  renders each row once, with one name lookup for the whole load.
- A task renamed from its title keeps the old name in the copy.
- A kind change gives the task a new id. A screen that held the old
  id follows it, as it follows a pending id.
- A repeat whose kind changed has a next row at another id. An untick
  of that task finds no next row to take back.
- The text rules retire one at a time. A column rule must earn the
  cost of the extra parse first.
