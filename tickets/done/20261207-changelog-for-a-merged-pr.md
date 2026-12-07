---
title: A later PR can supply the changelog for a merged one
created: 2026-12-07
priority: high
assignee: omp
pr: 284
depends: []
---

## Spec

`scripts/check-release-notes.sh` reads only each PR's own squash
commit. Merged #275 changed visible app code and has no changelog
line and no `Changelog: none`. No later PR can clear it, so 1.5.0 cannot
ship.

`pr-land` writes the squash body as the gate line alone, so a
`Changelog: none` written in a PR never reaches main either.

Let a later squash commit cover an earlier PR. The commit must change
`CHANGELOG.md` and carry a trailer line `Changelog-for: #<number>`.
One commit can carry many trailers. Then write the notes for #275.

## Acceptance

- [x] A later commit that changes `CHANGELOG.md` and carries
      `Changelog-for: #N` clears PR N.
- [x] A trailer on a commit that skips the changelog covers nothing.
- [x] A trailer on a commit before PR N's merge covers nothing.
- [x] A trailer on a commit before the `--since` tag covers nothing.
- [x] The usage text and the README name the trailer.
- [x] `CHANGELOG.md` has notes for #275 under 1.5.0.
- [x] Until this PR merges, the check still flags #275.

## Outcome

`check-release-notes.sh` reads a `Changelog-for: #<number>` line on a
later commit that changes `CHANGELOG.md`. The commit must follow the
PR's merge and the last tag. Seven new test cases cover it. The README and
the usage text name the trailer.

The 1.5.0 notes for #275 sit in `CHANGELOG.md`. The commit that holds
them carries `Changelog-for: #275`, and the squash body must keep that
line. Before that commit, the check flags #275 on this branch. With it,
the check is clear.

ADR `20261119-changelog-line-for-visible-changes` has the amendment.
`pr-land` still drops a `Changelog: none` from the squash body. That
belongs to its own session.
