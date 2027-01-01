---
title: Worktree setup stops dying without a message
created: 2026-12-30
priority: normal
assignee: work-laptop
pr: 414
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

- [x] setup reads every line of a long worktree list
- [x] setup keeps a space in the main checkout path
- [x] a test fails every time on the old line and passes on the new one
- [x] no `pipefail` script lets `grep -q` quit on a long writer

## Outcome

`sed -n '1s/^worktree //p'` replaces the `awk`. It reads to the end of
the list and keeps the whole path. `scripts/test-worktree-setup.sh` puts
a stub `git` with a long list and a spaced path in front of the script.
`make ci` runs it.

Eleven `grep -q` pipes in the verify scripts and journeys had the same
shape, with `adb`, `avdmanager` or `git status` as the writer. Each now
reads the writer's full output from a here-string. A stub replay showed
the wrong answer before and the right one after. No emulator ran them.

`android-host.sh` still pipes `emulator -accel-check` into `grep -q`.
Its output is a few lines, so it stayed.

project-template's own `scripts/worktree-setup.sh` has the same `awk`
line and needs its own ticket.
