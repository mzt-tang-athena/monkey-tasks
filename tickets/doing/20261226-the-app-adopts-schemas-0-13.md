---
title: The app adopts schemas 0.13
created: 2026-12-26
priority: high
assignee: work-laptop
pr:
depends: []
---

## Spec

The app pins `@mzt-tang-athena/schemas` `^0.10.0`. Contracts
has published 0.13.0. Its sync core judges each change on
its own. One bad change can no longer block the phone's sync.
ADR `20261224-one-bad-change-never-blocks-sync` in contracts holds
the rules.

What the app gets from 0.13.0:

- A pull lands every change it can read and parks the rest.
- A local change stamped over a day ahead gets a fresh stamp at
  the next reply. It no longer blocks every later push.
- A push to a 0.13.0 server lands its good changes. The server
  names each refused one, and the phone parks it.
- 0.11.0 gives quests and series rows, with a `makes` column.
- 0.12.0 needs Node 26 and refuses a date not on the calendar.

Bump the pin and migrate every caller of a changed API. Delete
the uses of APIs the core no longer needs:

- `applyPull` returns `{ applied, rejected }`.
- `recordPush` takes changes it has not parsed and returns
  `rejected`. `fake-athena.ts` serves the 0.13.0 push reply.
- `StampAheadError` no longer leaves `applyPull`.
- A `TaskRow` carries `makes`.

Show the user what the core now holds back, in Settings:

- `applyPushResponse` throws `UnsentRejectionError` when a server
  names a change the phone never sent. It holds back every later
  push. Settings names the problem and the way out. The contracts
  #48 review asked for this.
- A parked change waits in the local `rejected` table. Settings
  lists each one with its reason, and offers Retry and Drop through
  `retryRejected` and `dropRejected`.

This covers ticket `20261221-sync-client-survives-a-bad-change`,
which waited on the contracts fix. Close it in the same PR.

athena's tasks server lives in athena-infra
(`compose/tasks-server`). It runs schemas 0.11.0 on Node 24. Its
move to 0.13.0 is athena's to make. The wire works in either order.
The PR names what athena must change.

## Acceptance

- [ ] `app/package.json` pins `^0.13.0` and the lockfile resolves
  0.13.0.
- [ ] Every caller of a changed API takes the 0.13.0 shape.
- [ ] tsc, ESLint and vitest pass.
- [ ] A pull with one change of an unknown shape lands the rest.
- [ ] A local change stamped ahead no longer blocks other pushes.
- [ ] A server rejection of one change lands the rest. The real
  sync client and a fake 0.13.0 server show it.
- [ ] Settings names an `UnsentRejectionError` and its way out,
  tested through the real sync client.
- [ ] Settings lists each parked change with its reason, and Retry
  and Drop settle it.
- [ ] The sync model matches the 0.13.0 core. `check.sh --deep` and
  the replays pass.
- [ ] The restored phone, refused push and torn note tests from
  #367, #369 and #376 still pass.

## Outcome
