---
title: Contracts get task and list rows and the change record
created: 2026-12-14
priority: high
assignee: omp
pr:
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
- [ ] Row and change schemas ship with tests
- [ ] The 107 live notes map to rows with no loss, in a test
- [ ] `VOCABULARY.md` maps each column to its property

## Outcome
(filled in before moving to done/)
