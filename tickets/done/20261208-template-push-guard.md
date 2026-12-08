---
title: Take the template push guard
created: 2026-12-08
priority: normal
assignee: opencode
pr: 291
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

- [x] `make sync-template` brings `hooks/pre-push`, `scripts/check-new-comments.py`, `scripts/test-no-comments.sh`, and the updated scripts.
- [x] `.githooks/pre-push` execs `hooks/pre-push` and stays executable.
- [x] `make lint` passes and runs `test-no-comments`.
- [x] The guard refuses a push that adds a comment, and lets a clean push through to `hooks/pre-push.local`.

## Outcome

`hooks/pre-push` arrived by sync at mode 755. The new `.githooks/pre-push`
is a one-line wrapper at mode 755. The sync leaves
`.githooks/pre-commit` alone. `make lint` runs `test-no-comments` (74 assertions) and passes.

In a scratch clone with `core.hooksPath=.githooks` and a temp bare
remote, the guard refused a push that adds a comment line. It named
`tools/demo.sh:2`. A clean push passed and ran `hooks/pre-push.local`.
`NO_COMMENTS_ACK=1` let the comment through.

This branch's own push passed the guard with no ack. The repo already
carried the template scripts that hold the comment lines.
