---
title: Take the template push guard
created: 2026-12-08
priority: normal
assignee: opencode
pr:
depends: []
---

## Spec

project-template now owns `hooks/pre-push`. The hook refuses a push that
adds a code comment. Then it runs `hooks/pre-push.local` when the repo
has one.

This repo points Git at `.githooks`, so it needs a one-line
`.githooks/pre-push` that runs the template hook. The sync keeps the
guard current after that.

## Acceptance

- [ ] `make sync-template` brings `hooks/pre-push`, `scripts/check-new-comments.py`, `scripts/test-no-comments.sh`, and the updated scripts.
- [ ] `.githooks/pre-push` execs `hooks/pre-push` and stays executable.
- [ ] `make lint` passes and runs `test-no-comments`.
- [ ] The guard refuses a push that adds a comment, and lets a clean push through to `hooks/pre-push.local`.

## Outcome
(filled in before moving to done/)
