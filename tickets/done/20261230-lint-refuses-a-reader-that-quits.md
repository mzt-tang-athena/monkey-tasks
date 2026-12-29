---
title: The lint refuses a pipe into a reader that quits early
created: 2026-12-30
priority: normal
assignee: work-laptop
pr: 415
depends: [20261230-worktree-setup-reads-the-whole-list]
---

## Spec

A reader such as `head` or `grep -q` can close a pipe before the writer
ends. The writer gets SIGPIPE, and `pipefail` fails the script or takes
the wrong branch. Nothing refuses a new pipe of that shape.

## Acceptance

- [x] a check fails on a bash pipe into a reader that can quit early
- [x] `make lint` and CI run the check
- [x] the check fails on the lines the worktree setup fix replaced
- [x] every pipe it finds gives the same answer as before

## Outcome

`scripts/check-pipes.mjs` reads every tracked bash script and refuses a
pipe into `head`, `grep -q`, `grep -m`, `grep >/dev/null`, or an `awk`
or `sed` that stops early. `make lint`, `make ci` and the CI docs job run
it. ShellCheck has no rule for this shape.

It refused 61 pipes, and each now reads all its input. Stub writers gave
the same answer from the old and new reader on short input. On long input
the new reader still answers where the old one failed. No emulator ran the
changed journeys or scripts.

It skips the files `scripts/template-files.txt` lists, which a repo must
not edit. That leaves one pipe in `check-records.sh` and two in
`check-tickets.sh`, each fed by a file name or a ticket.
`check-secrets.sh` was not read.

The check reads text, not a shell syntax tree. A reader behind a variable
or a function passes, as do `read`, `cmp` and `grep -l`.
