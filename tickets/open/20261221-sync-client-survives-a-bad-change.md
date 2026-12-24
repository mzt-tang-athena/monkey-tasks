---
title: The sync client survives a bad change
created: 2026-12-21
priority: high
assignee:
pr:
depends: []
---

## Spec

Depends on contracts ticket `20261221-sync-survives-a-bad-change`,
which makes the core apply changes one at a time.

Today one bad change stops this phone's sync for good:

- `pullResponse.parse` in `app/src/lib/sync/engine.ts` throws on
  one change from a newer schema, and the whole pull fails.
- A local change stamped over a day ahead blocks every later push.
- `observeServerTime` learns the clock offset only after the first
  good sync, so stamps written before it stay wrong.

- Parse each pulled change on its own, and keep the bad ones.
- Act on the core's rejected list: restamp or park each local
  change, as the contracts ADR decides.
- Show a stuck change in Settings with its reason and a way out.

The sync model reproduces both cases. Its checks
`finding-newer-field-stops-the-pull` and
`finding-ahead-stamp-holds-back-the-batch` live in
`.claude/skills/check-sync-model`. Flip them to `pass` with the fix.

## Acceptance

- [ ] A pull with one change of an unknown shape lands the rest.
- [ ] An ahead local change no longer blocks other pushes.
- [ ] Settings names a stuck change and its reason.
- [ ] Tests cover both cases with the real client and a fake server.

## Outcome
