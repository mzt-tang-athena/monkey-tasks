# A private key signs the releases

- **Status:** accepted
- **Date:** 2027-01-02
- **Amends:** 20261121-one-script-runs-a-release

## Context

Android takes an update only when its signer matches the installed app.
Every release up to 1.5.3 carries the signature of the debug key that
`expo prebuild` writes. That key ships in the `expo` npm package, with a
password everyone knows. The check then means nothing. Anyone can sign
an APK that the phone takes as the next version. That APK could read the
app's saved data.

A new key alone does not help, because the phone would refuse it. The
owner would have to uninstall the app and lose what it keeps to itself.

## Decision

We move to a private key through Android's key rotation. The public key
signs a lineage once. The lineage names the private key as its
successor. Every release carries it, so an installed app takes the next
release as a normal update. After that the phone refuses the public key.

### The public key keeps two rights

A lineage lists what the old key may still do. We keep `installed data`
and `permission`, because the update needs both. The app declares a
signature permission of its own, which AndroidX adds. Without the
`permission` right, Android refuses the update with
`INSTALL_FAILED_DUPLICATE_PERMISSION`.

That right has a price. Another app signed with the public key can hold
this app's own permission. From API 33 Android guards the same receivers
by itself. Below that, such an app could send them a broadcast. The
owner would have to install that app first.

We turn off `shared uid` and `auth`, which the app does not use.
`rollback` is off by default, and it must stay off. With it on, the
phone takes the public key back, and the move achieves nothing.

### The rotation starts at API 28

`apksigner` starts a rotation at API 33 unless told otherwise. Phones
from API 28 to 32 would then keep the public key for good. We pass
`--rotation-min-sdk-version 28`, the lowest value that Android has a
signature block for.

Google advises against rotation below API 33. Its reasons are faults
with shared user ids, and with permissions between apps. This app shares
neither with another app. We proved the move on API 35 only. Prove it on
API 28 and 32 before a phone on those versions takes it.

The app's `minSdk` is 24. API 24 to 27 cannot read a lineage, so those
phones keep the public key and stay exposed.

### The key is a file, and the owner types its password

`scripts/release.sh` builds on the owner's machine, and agents run there
in the same account. We compared places by what an agent could reach.

| Place | What an agent there can do |
| --- | --- |
| A file, and a password typed at release time | copy a file it cannot open |
| A file, and a password the machine fetches | sign anything at any time |
| A file on a USB stick, and a typed password | nothing until the owner plugs it in |
| A CI secret | sign through any workflow it can push |

We take the first. A machine that fetches the password with no person
there hands it to every process in that account.

`RELEASE_KEYSTORE` can name a file on a stick, so the third needs no
change here. The owner can move to it at any time.

The script reads the password from the terminal. It passes the password
to `apksigner` through a pipe. It never enters a command line, the
environment, a file or a log.

### The script fails closed

`signing/` holds the lineage and the certificate's fingerprint. Both are
public. The lineage holds two certificates, their rights and one
signature, and no private key. Every release carries a copy anyway.

`scripts/release-signing.sh` refuses to start without the key file, the
lineage and the fingerprint. After it signs, it reads the signer back
from the APK. It refuses any signer but the one in `signing/`. It
refuses an APK that an older phone could not install, and a lineage that
differs from ours.

Gradle still signs with the public key. Test builds keep that signature,
so no test build can pass the check.

## Alternatives we rejected

- Keep the public key. Only the owner's care would stop a fake update.
- Start over with a new key. That costs a reinstall and the saved data.
- Let Gradle sign the release. Every build would then need the key.
- Start the rotation at 33. Phones on API 28 to 32 stay exposed.
- Raise `minSdk` to 28. That drops phones to fix a risk they can avoid.

## Consequences

- **An agent cannot release alone.** The owner types the password after
  the build, for a rehearsal too.
- **A lost key ends the updates.** Phones would need a reinstall. The
  owner keeps two copies, and `try-key` tests each one.
- **Every later release must carry the lineage.** A phone that skips
  from 1.5.3 or earlier refuses a release without it.
- **The start at API 28 cannot move up.** A phone that took the private
  key would refuse a release that shows it the public one.
- A phone stays exposed until it takes a release with the new key.
- A test build no longer installs over a release. The proof of an update
  from a published APK signs a copy of it with the public key.
- An agent in the same account could still change a tool so that it
  keeps the next password typed. The check of a clean `main` narrows
  that, and a key in a hardware token would close it. `apksigner` can
  use one, and the fingerprint would stay the same.
