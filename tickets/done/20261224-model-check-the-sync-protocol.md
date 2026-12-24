---
title: Model-check the sync protocol
created: 2026-12-24
priority: high
assignee: work-laptop
pr: 362
depends: []
---

## Spec

Sync bugs keep reaching the phone. Async changes clobber each other
between the app, Obsidian LiveSync and the athena tasks server. Tests
check the orders someone thought to write. A model checker checks
every order inside a stated bound.

- Model the actors in TLA+: the app's sync client, the athena tasks
  server, LiveSync and an outside vault writer.
- Include message loss, duplication and reordering, and a crash and
  restart of the app.
- State each invariant in one plain sentence first. The sync keeps
  every acknowledged edit. Replicas converge once writes stop. No
  edit lands twice. A bad change never poisons the queue.
- Check them with TLC. Each counterexample is a finding: map it to
  the code, and write a ticket per real bug, ordered by impact.
- Fix no product code here.
- Leave a project-local skill that reruns the check. It says how to
  tell whether a code change needs a model change.

## Acceptance

- [x] A TLA+ model covers the four actors, loss, duplication and a
  crash.
- [x] Each invariant has a plain sentence, and TLC checks it.
- [x] Each invariant fails on a broken variant of the code it guards.
- [x] Each counterexample maps to code, and each real bug has a ticket.
- [x] A project-local skill reruns the check in one command.
- [x] The check runs in CI's existing job, or in the local gate when
  it takes over two minutes.

## Outcome

The `check-sync-model` skill holds three TLA+ models. TaskSync covers
the phone, the desk and the athena server, with loss, duplicate
requests, slow replies, kills, compaction and restores. NoteSync
covers the app, Obsidian, LiveSync and the desktop on one note.
RepeatSync covers the untick rule across two devices.

TLC runs 19 checks in CI's `code` job, in 37 seconds there. Six
replays drive the task findings on the real client and core.

- The core push, pull, dedupe and compaction keep every promise
  inside the bounds.
- Five new tickets hold the real bugs. Each names its check and
  the code it maps to.
- Two findings point at open tickets, one at an accepted ADR gap,
  and one sits inside LiveSync.
