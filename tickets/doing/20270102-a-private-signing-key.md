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

Move the releases to a private key. The owner picked the design on
2027-01-02: a new key signs alone, and each phone reinstalls once. It
ships alone as 1.5.4.

The owner also decided that the build server holds the key's password.
An agent there can then run a release without the owner.

## Acceptance

- [x] The release script signs with the private key and no lineage.
- [x] It refuses a missing key, a second signer and any lineage.
- [x] It checks the signer for every Android version the app supports.
- [x] It gets the password from a command, or asks on the terminal.
- [x] A wrong password stops the run before the build.
- [x] GitHub gets a draft, and the script publishes it once checked.
- [x] CI runs `make test-release`.
- [x] An emulator ran the whole reinstall, from a phone with data.
- [x] The phone then refuses every APK the public key signs.
- [x] Each release's notes show the fingerprint from the repo.
- [ ] The owner made the key and tested both backups.
- [ ] The build server has the password, and `check` passes there.
- [ ] `signing/` is on main.

## Outcome

ADR `20270102-a-private-key-signs-the-releases` has the decision.
`docs/guides/keep-the-release-key.md` has the owner's steps. This ticket
stays open until the owner made the key and `signing/` is on main.

The first plan was a normal update. A security review found that it
leaves the public key a way in. On Android 11 and later, an app that the
public key signed can then run code inside ours.

**The app cannot list all the text that only a phone has.** A task's
note typed before a kill can hide until someone opens that task. The
guide says where to look before the uninstall.

A release smoke leaves the release key's app on the shared emulator. A
test build could not replace it, so `FRESH=1` now removes it.

Not tested: any Android version but 15, and a real phone.
