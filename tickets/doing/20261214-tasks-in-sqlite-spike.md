---
title: Spike tasks and lists in SQLite, synced to athena
created: 2026-12-14
priority: high
assignee: omp
pr:
depends: []
---

## Spec

Tasks and lists live as markdown notes today. Every recent write bug
comes from one fact. A task is a file that another process may rewrite.
ADR `20261210-how-the-app-writes-the-vault` and PRs #295 to #303 are the
cost. No other note links to any of 40 task notes.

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

- [ ] A spike report under `docs/` with each variant's evidence.
- [ ] A recommendation and a proposed ADR that amends 0002 and 0003.
- [ ] Child tickets for the real build, in order, with `depends`.
- [ ] Prototype code stays out of `app/src`.

## Outcome
(filled in before moving to done/)
