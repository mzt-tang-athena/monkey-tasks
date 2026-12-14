---
title: Spike tasks and lists in SQLite, synced to athena
created: 2026-12-14
priority: high
assignee: omp
pr: 304
depends: []
---

## Spec

Tasks and lists live as markdown notes today. Every recent write bug
comes from one fact. A task is a file that another process may rewrite.
ADR `20261210-how-the-app-writes-the-vault` and PRs #295 to #303 are the
cost. No other note links to any of the 46 task notes.

The operator chose a spike on 2026-12-14. The question: should tasks and
lists move to an app-owned SQLite, synced to a central store on athena?
The journal and inbox stay markdown either way.

Operator calls so far:

- Obsidian keeps a view of tasks. A read-only copy that athena writes
  is the default.
- An Obsidian plugin that reads, and maybe edits, the central store is
  the other way. Weigh both.
- Writers: the phone for sure. Desktop and athena agents likely.

The spike is throwaway. Its output is a decision, with evidence.

- Compare two sync shapes. One is our own small sync to athena.
- It keeps SQLite on the phone and a change log.
- The newest write wins per field, by push and pull.
- The other shape is Evolu with a self-hosted relay.
- Check PowerSync and Turso Sync only enough to say why not.
- Measure a tick and a reminder press from a headless start.
- Prove a merge: phone and desktop edit one task offline, then sync.
- Show the import of the live task notes and the Obsidian copy.

## Acceptance

- [x] A spike report under `docs/` with each variant's evidence.
- [x] A recommendation and a proposed ADR that amends 0002 and 0003.
- [x] Child tickets for the real build, in order, with `depends`.
- [x] Prototype code stays out of `app/src`.

## Outcome
The spike recommends going, with our own small sync (variant A).
Report: `docs/spike-tasks-in-sqlite.md`. Proposed ADR:
`20261214-tasks-live-in-sqlite`, amending 0002 and 0003.

- Merge proof: both variants keep two edits to different fields.
  The later stamp wins on one field. A delete holds.
- Import of the live vault: 107 work notes, 1 list, 0 failures.
- Export: 107 of 107 notes read back with equal fields and bodies.
- Tick and press cost in Node: 5.6 to 7.7 ms for A, 103 to 115 ms
  for Evolu. Neither number covers a phone.
- Evolu breaks the web build, wants TypeScript 7, and writes
  durably only after a callback.
- Desktop: a read-only copy for Obsidian, the web build for edits.
  No Obsidian plugin.
- 13 child tickets in `tickets/open/`, contracts first.
- Open: deeds. Decided later: the clock offset, the import on athena.
