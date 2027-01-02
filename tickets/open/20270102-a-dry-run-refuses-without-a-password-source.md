---
title: A release dry run refuses with no password source
created: 2027-01-02
priority: normal
assignee:
pr:
depends: []
---

## Spec

This code is in PR 426, which is not merged.

`scripts/release.sh <version> --dry-run` says `every check passed` with
no terminal and no `RELEASE_KEY_PASSWORD_COMMAND`. The real run in the
same shell then refuses.

The block for that case begins with `! $dry_run`. The check before it,
`scripts/release-signing.sh check`, passes with no command and says that
it tried no password. The case "a dry run with no terminal" in
`scripts/test-release.sh` expects the pass.

## Acceptance

- [ ] A dry run with no terminal and no command names that blocker
- [ ] A dry run with a terminal or a command says what it says today
- [ ] The test expects the refusal

## Outcome

(filled in before moving to done/)
