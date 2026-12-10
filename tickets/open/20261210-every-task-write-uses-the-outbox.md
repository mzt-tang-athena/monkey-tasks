---
title: Every task write uses the outbox
created: 2026-12-10
priority: normal
assignee:
pr:
depends: [20261210-one-outbox-for-vault-writes]
---

## Spec

Step 3 of ADR `20261210-how-the-app-writes-the-vault`. Move every
task write that remains onto the outbox, then delete the vault
queue. `docs/write-paths.md` lists them.

- Field changes, reorder drops, the editor, capture, evergreen drops,
  delete, restore and clear done each become an intent kind.
- A reorder drop is one intent over many notes. It keeps today's
  rule: a failed note puts the others back.
- The editor keeps its text check on the body, because a body has
  no smaller field.
- Delete `VAULT_SCOPE`, `use-vault-mutation.ts` and the read gate
  once nothing calls them.
- Update `docs/write-paths.md`.

## Acceptance

- [ ] No task write runs outside the outbox.
- [ ] The vault queue code no longer exists.
- [ ] The web suite and the emulator journeys pass.

## Outcome
