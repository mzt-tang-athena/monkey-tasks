---
title: Take the guard fix for rebased pushes
created: 2026-12-09
priority: normal
assignee: opencode
pr: 292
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

- [x] `hooks/pre-push` and `scripts/check-new-comments.py` are 100755 and
      match project-template main.
- [x] `make check-template` reports `0 differ, 0 missing`.
- [x] `make lint` passes, including `test-no-comments`.
- [x] On a scratch remote, a branch rebased onto a newer commented main
      and pushed with `--force-with-lease` passes with no ack.
- [x] The guard refuses an own comment line added after that, naming only it.

## Outcome
`make sync-template` took the guard fix from project-template 6166656.
`hooks/pre-push` and `scripts/check-new-comments.py` are 100755 in HEAD and
byte-identical to template main. `make check-template` reports
`0 differ, 0 missing`, and `make lint` passes with test-no-comments.

A scratch bare remote with the repo's hook path shows both cases. A branch
rebased onto a newer commented main and pushed with `--force-with-lease`
passes with no ack. The guard refuses a pushed own comment line, and the list
names only that line.

The first sync ran the older sync script and left the modes, so it needed
a second run. No push needed `NO_COMMENTS_ACK`.
