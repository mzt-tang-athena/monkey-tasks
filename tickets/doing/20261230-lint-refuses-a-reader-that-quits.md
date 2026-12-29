---
title: The lint refuses a pipe into a reader that quits early
created: 2026-12-30
priority: normal
assignee: work-laptop
pr:
depends: [20261230-worktree-setup-reads-the-whole-list]
---

## Spec

A reader such as `head` or `grep -q` can close a pipe before the writer
ends. The writer gets SIGPIPE, and `pipefail` fails the script or takes
the wrong branch. Nothing refuses a new pipe of that shape.

## Acceptance

- [ ] a check fails on a bash pipe into a reader that can quit early
- [ ] `make lint` and CI run the check
- [ ] the check fails on the lines the worktree setup fix replaced
- [ ] every pipe it finds gives the same answer as before

## Outcome

(filled in before moving to done/)
