---
title: A hung password command stops the release
created: 2027-01-02
priority: low
assignee:
pr:
depends: []
---

## Spec

This code is in PR 426, which is not merged.

`read_password` in `scripts/release-signing.sh` runs
`RELEASE_KEY_PASSWORD_COMMAND` with no time limit. `scripts/release.sh`
runs `check` inside `$(...)`. A helper that hangs stops the release with
no message.

Reproduction: set the variable to a script that only sleeps, and run
`scripts/release-signing.sh check`.

## Acceptance

- [ ] A command that gives no password in a set time ends with an error
- [ ] The error names the command and the limit
- [ ] `release.sh` prints that error and stops
- [ ] A person who types at the terminal gets no time limit
- [ ] A test with a short limit covers it

## Outcome

(filled in before moving to done/)
