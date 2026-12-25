---
title: A refused push still pulls
created: 2026-12-24
priority: normal
assignee: work-laptop
pr: 369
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

- [x] A phone with a refused push still pulls other devices'
  edits.
- [x] A test covers it with the real client and the fake
  server.
- [x] The model check passes with its expectation flipped to
  `pass`.

## Outcome

PR 369. `pushThenPull` in `app/src/lib/sync/service.ts` runs the
pull after any push failure but one. A push that cannot reach the
server or times out throws `ServerUnreachable`. That run still
skips the pull, so a dead network never waits twice. The run fails with the
push's reason, and Settings shows it.

- `service.test.ts` drives the real client and the fake server
  with a phone two days ahead. It also checks a 500 push pulls,
  and an offline push does not.
- `engine.test.ts` pins which failures count as unreachable.
- The model's `PushRefused` now moves to the pull. The check
  `finding-ahead-stamp-stops-the-pull` passes. The new
  `mutant-refusal-skips-the-pull` keeps the old path, so the
  property still bites.
- Its replay now asserts the fixed behavior: one more pull, and
  the desk's edit arrives. It stays as a regression test.
- ADR `20261215-app-sync-client` has a dated amendment.

Left for contracts: an ahead stamp still blocks the push after
someone fixes the clock, because `Clock.tick` keeps the larger stamp.
The replay still shows it. Contracts ticket
`20261221-sync-survives-a-bad-change` lets the good changes
through. It does not change the clock.
