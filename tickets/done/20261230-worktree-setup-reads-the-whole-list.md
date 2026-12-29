---
title: Worktree setup stops dying without a message
created: 2026-12-30
priority: normal
assignee: work-laptop
pr:
depends: []
---

## Spec

`scripts/worktree-setup.sh` sometimes exits 141 with no output. It reads
the main checkout path with `git worktree list --porcelain` piped to an
`awk` that exits on the first line. With many worktrees git is still
writing, gets SIGPIPE, and `pipefail` ends the script. At `b7ada15a`,
with a 344 line list, the pipeline failed 5 times in 10. The same `awk`
also cut a path that holds a space.

Other scripts can fail the same way where a long writer feeds a reader
that quits early.

## Acceptance

- [ ] setup reads every line of a long worktree list
- [ ] setup keeps a space in the main checkout path
- [ ] a test fails every time on the old line and passes on the new one
- [ ] no `pipefail` script lets `grep -q` quit on a long writer

## Outcome
