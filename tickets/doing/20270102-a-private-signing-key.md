---
title: A private key signs the releases
created: 2027-01-02
priority: high
assignee: work-laptop
pr: 426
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

- [x] An update from 1.5.2 keeps the task, grant, token and reminder.
- [x] The phone then refuses every APK the public key signs.
- [x] The release script signs with the private key and the lineage.
- [x] It refuses a missing key, a wrong signer and a changed lineage.
- [x] An agent cannot sign a release without the owner. It can still
      capture the password, or swap the APK, while the owner signs.
- [x] The script reads the signer again before and after the release.
- [ ] The owner picked design A or design B in the ADR.
- [x] Each release's notes show the fingerprint from the repo.
- [ ] The owner made the key and tested both backups.
- [ ] The owner's lineage and fingerprint are on this branch.

## Outcome

Waits for the owner's choice. ADR
`20270102-a-private-key-signs-the-releases` has two designs, and
`docs/guides/keep-the-release-key.md` has the owner's steps. This ticket
stays open until the owner picks one and adopts the key on this branch.

A security review found that the normal update leaves the public key a
way in. On Android 11 and later, an app that the public key signed can
run code inside ours. A new key with no lineage closes that, and it
costs one reinstall per phone.

Android 15 (API 35) took the update from the published 1.5.2 and kept
everything. That covers the task, the folder grant, the token in
encrypted storage and a reminder that rang after the update. It then
refused the public key at every version, and a stranger's forged
lineage.

The first design turned off every right of the public key but
`installed data`. Android refused that update, because the app declares
a permission of its own. The lineage now keeps `permission` too, and the
script refuses a lineage without it.

A release smoke leaves the release key's app on the shared emulator. A
test build could not replace it, so `FRESH=1` now removes it.

Not tested: a phone on API 28 to 32, where the new key must also work.
The laptop has only the API 35 image. Prove API 28 and 32 before this
ships, or say that no phone runs them. Android's own backup across the
change of key has no proof either.
