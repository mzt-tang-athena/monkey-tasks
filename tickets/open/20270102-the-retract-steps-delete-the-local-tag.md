---
title: The printed retract steps delete the local tag
created: 2027-01-02
priority: normal
assignee:
pr:
depends: []
---

## Spec

A release that fails its download check prints commands to retract it.
They leave the tag in the clone. The next run then refuses with `tag
v<version> already exists in this clone; delete it if the last run stopped
before the push`. That advice is for another case.

- On main, `scripts/release.sh` prints `gh release delete <tag> --yes`.
  The tag also stays on GitHub.
- In PR 426, which is not merged, it prints
  `gh release delete <tag> --yes --cleanup-tag`. The refusal for an
  earlier run's draft prints it too. `--cleanup-tag` removes only the tag
  on GitHub. Two cases in `scripts/test-release.sh` expect that command.

The second-run case in `scripts/test-release.sh` deletes the local tag by
hand, so no test sees this.

## Acceptance

- [ ] Each printed retract step removes the release and both tags
- [ ] `docs/guides/cut-a-release.md` still matches what the script prints
- [ ] A test runs the printed commands, and the next run gets past the tag

## Outcome

(filled in before moving to done/)
