---
title: Contracts get task and list rows and the change record
created: 2026-12-14
priority: high
assignee: omp
pr: 306
depends: []
---

## Spec
Spike: `docs/spike-tasks-in-sqlite.md`. ADR
`20261214-tasks-live-in-sqlite` (accepted). Contracts change first.

Work in the contracts repo, `packages/schemas`:

- A `taskRow` schema: one column per task field. Link fields hold
  row ids. Unknown frontmatter keys live in `extra`.
- A `listRow` schema.
- A `change` record: stamp, table, row, column, value, node.
- The stamp format: 13-digit ms, 4-digit hex counter, node id. It
  sorts as text.
- A contracts ADR for the row shape, with the stamp rule.
- Name every column that has a vault property. Write the map in
  `VOCABULARY.md`.

The app bumps its `contracts` pin in the PR that needs it.

## Acceptance
- [x] Row and change schemas ship with tests
- [x] The 107 live notes map to rows with no loss, in a test
- [x] `VOCABULARY.md` maps each column to its property

## Outcome
Contracts PR 33 ships the shapes in `@mzt-tang-athena/schemas`
0.8.0. The app keeps its old pin until a ticket needs the shapes.

- `taskRow`, `listRow`, `change` and the stamp helpers.
- `taskRowFromNote` and `taskNoteValues` hold the spike's mapping.
  The sync core reuses them for the import and the export.
- The live vault maps with 0 failures: 46 tasks, 61 deeds, 1 list.
  The test keeps no live note, because the repo is public.
- Contracts ADR `20261214-task-row-shape` holds the row shape and
  the stamp rule.
- Columns differ from the spike: `sort_order`, `list_id`, `previous_id`,
  `blocked_by_ids`, `after_ids`, `series_id`, boolean `deleted`.
- Links hold row ids. The spike held names for series, blocked by
  and after.
- Next, `contracts-task-sync-core` owns the clock, the wire batch and
  the SQL tables. It also owns the next repeat's row id.
