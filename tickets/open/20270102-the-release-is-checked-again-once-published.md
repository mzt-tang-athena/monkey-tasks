---
title: The script checks the release again after it publishes
created: 2027-01-02
priority: low
assignee:
pr:
depends: []
---

## Spec

This code is in PR 426, which is not merged.

`scripts/release.sh` downloads the draft, checks its checksum and its
signer, and then publishes it. Nothing reads the files again after
`gh release edit --draft=false`. A file that changes between the check
and the publish goes out unseen. On main the download comes after the
publish.

## Acceptance

- [ ] After publishing, the script downloads the release and compares the
      checksum with its own
- [ ] A mismatch says that the release is live, and how to retract it
- [ ] A test fails when the file changes between the draft check and the
      second download

## Outcome

(filled in before moving to done/)
