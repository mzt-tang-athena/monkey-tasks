---
title: A private key signs the releases
created: 2027-01-02
priority: high
assignee: work-laptop
pr:
depends: [20261120-release-script]
---

## Spec

The debug key that `expo prebuild` writes signs every release so far.
That key ships inside the `expo` npm package, and its password
is in Expo's docs. Anyone can sign an APK with it, and a phone with the
app would take that APK as an update.

Move the releases to a key that only the owner holds. The move must be a
normal update: no reinstall and no lost data. Android calls this key
rotation. The old key signs a small file, the lineage, that names the
new key as its successor.

The owner approved this on 2027-01-02, as a small release of its own
after 1.5.3. Nothing here merges before 1.5.3 is out.

Settle these by running them, with throwaway keys:

1. What survives the update from the published 1.5.2.
2. What the phone refuses afterwards.
3. Which Android versions honour the rotation.
4. New installs, and phones that skip releases.
5. Whether a test build can pass for a release.

## Acceptance

- [ ] An update from 1.5.2 keeps the task, grant, token and reminder.
- [ ] The phone then refuses every APK the public key signs.
- [ ] The release script signs with the private key and the lineage.
- [ ] It refuses a missing key, a wrong signer and a changed lineage.
- [ ] An agent cannot sign a release without the owner.
- [ ] The fingerprint is in the repo and in every release's notes.
- [ ] The owner made the key and tested both backups.
- [ ] The owner's lineage and fingerprint are on this branch.

## Outcome
