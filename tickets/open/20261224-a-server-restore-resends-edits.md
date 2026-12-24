---
title: A server restore makes phones send their edits again
created: 2026-12-24
priority: normal
assignee:
pr:
depends: []
---

## Spec

Found by the sync model, check
`finding-server-restore-loses-pushed-edits` in
`.claude/skills/check-sync-model`.

A phone marks a change pushed once the server answers. It never
sends that change again. If athena restores its tasks database from
a backup, it loses every change pushed after that backup for good.
TLC's path:

1. The server backs up its database.
2. You edit a task on the phone. The phone pushes it and marks it
   pushed.
3. The server restores the backup.
4. The phone has nothing left to send. The desk never gets the
   edit.

The cursor breaks too. A phone's cursor can point past the
restored feed's last `seq`. It then skips the server's next
changes up to that number.

The fix needs both sides:

- athena gives its feed an id that a restore changes, and
  sends it with each reply.
- A client that sees a new id resets its cursor and sends its
  whole log again. `recordPush` already drops a change it has.

Name athena's part in its own ticket in athena-infra. The replay
`finding-server-restore-loses-pushed-edits` shows the loss on the
real client.

## Acceptance

- [ ] After a server restore, each phone's edits reach the server
  again.
- [ ] A phone whose cursor points past the feed pulls the feed
  again.
- [ ] Tests cover both with the real client and a fake server.
- [ ] The model check passes with its expectation flipped to
  `pass`.

## Outcome
