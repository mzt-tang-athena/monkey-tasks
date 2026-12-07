---
title: A later PR can supply the changelog for a merged one
created: 2026-12-07
priority: high
assignee: omp
pr:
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

- [ ] A later commit that changes `CHANGELOG.md` and carries
      `Changelog-for: #N` clears PR N.
- [ ] A trailer on a commit that skips the changelog covers nothing.
- [ ] A trailer on a commit before PR N's merge covers nothing.
- [ ] A trailer on a commit before the `--since` tag covers nothing.
- [ ] The usage text and the README name the trailer.
- [ ] `CHANGELOG.md` has notes for #275 under 1.5.0.
- [ ] Until this PR merges, the check still flags #275.

## Outcome
