---
title: Take the exec-bit sync fix
created: 2026-12-09
priority: normal
assignee: opencode
pr:
depends: []
---

## Spec

project-template main (94ba917) fixes a false drift report in the sync.
The sync now compares and repairs only the exec bit. A checkout made under
umask 002 no longer prints `template: mode <path> (775 -> 755)` for every
synced file on each lint and push.

Take it with `make sync-template`, run twice. The first run uses the repo's
older script, which still compares full modes. The second run uses the new
one.

## Acceptance

- [ ] `make check-template` prints no `mode` line, in the worktree and in a
      fresh clone of the branch made under `umask 002`.
- [ ] `hooks/pre-push` and `scripts/check-new-comments.py` are 100755 in
      HEAD and match project-template main.
- [ ] `make lint` passes.

## Outcome
(filled in before moving to done/)
