---
title: Take the guard fix for rebased pushes
created: 2026-12-09
priority: normal
assignee: opencode
pr:
depends: []
---

## Spec

project-template main (6166656) fixes two things in the shared push guard.

- The guard judges a push only by the commits no remote ref holds. After a
  rebase onto a newer main and `--force-with-lease`, it no longer lists
  main's comment lines, so the push needs no `NO_COMMENTS_ACK`.
- Sync repairs a synced file with a wrong mode, and the guard skips
  template-owned paths.

Take both with `make sync-template`.

## Acceptance

- [ ] `hooks/pre-push` and `scripts/check-new-comments.py` are 100755 and
      match project-template main.
- [ ] `make check-template` reports `0 differ, 0 missing`.
- [ ] `make lint` passes, including `test-no-comments`.
- [ ] On a scratch remote, a branch rebased onto a newer commented main
      and pushed with `--force-with-lease` passes with no ack.
- [ ] The guard refuses an own comment line added after that, naming only it.

## Outcome
(filled in before moving to done/)
