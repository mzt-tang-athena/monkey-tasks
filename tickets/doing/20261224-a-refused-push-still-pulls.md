---
title: A refused push still pulls
created: 2026-12-24
priority: normal
assignee: work-laptop
pr:
depends: []
---

## Spec

Found by the sync model, check `finding-ahead-stamp-stops-the-pull`
in `.claude/skills/check-sync-model`.

`execute` in `app/src/lib/sync/service.ts` pushes, then pulls. A
push that throws skips the pull. One refused change then stops
this phone from receiving anything. TLC's path:

1. The desk edits a task and pushes it.
2. The phone's clock jumps two days ahead. You edit a task.
3. The phone syncs. The server refuses the push as stamped
   too far ahead.
4. The pull never runs, so the desk's edit never arrives.

Fixing the phone's clock does not help. `Clock.tick` in the
contracts core keeps the larger of the wall clock and its last
stamp. Each new stamp stays ahead until real time passes it. The
replay `finding-ahead-stamp-stops-the-pull` shows both.

A change that breaks a cell rule in `applyCell` does the same. The
server's `recordPush` throws, and the push fails with a 500.

The contracts ticket `20261221-sync-survives-a-bad-change` makes
the server take the good changes in a batch. This ticket is the
client half: the pull runs whatever the push did.

- Run the pull after a refused push. A network failure can
  still skip it.
- Record why the push failed, as today.

## Acceptance

- [ ] A phone with a refused push still pulls other devices'
  edits.
- [ ] A test covers it with the real client and the fake
  server.
- [ ] The model check passes with its expectation flipped to
  `pass`.

## Outcome
