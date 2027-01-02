# A private key signs the releases

- **Status:** accepted
- **Date:** 2027-01-02
- **Amends:** 20261121-one-script-runs-a-release

## Context

Android takes an update only when its signer matches the installed app.
Every release up to 1.5.3 carries the signature of the debug key that
`expo prebuild` writes. That key ships in the `expo` npm package, with a
password everyone knows. Anyone can sign an APK that the phone takes as
the next version. That APK could read the app's saved data.

The releases need a private key. We knew two ways to move the phones to
it. The owner picked one on 2027-01-02.

## Decision

**Design A: a new key signs alone, and each phone reinstalls once.** The
phone refuses the first release with the new key as an update. The owner
uninstalls the app and installs it again. Version 1.5.4 does this and
nothing else. Every later release is a normal update.

**The build server holds the key and its password.** An agent there can
run a release without the owner.

### Why not a normal update

We rejected design B: Android can change an app's key through an update.
The old key signs a small file, the lineage, that names the new key.
Every later release carries it. No one would reinstall anything.

The lineage leaves the public key a way in. On Android 11 and later, an
app that the public key signed can then run code inside ours:

1. `checkSignatures` compares two apps. With a lineage, it also accepts
   the **oldest** key in it. Ours would be the public key.
2. An app may start instrumentation in an app that matches.
3. Instrumentation runs with our user id, and reads our private files.

We read this in AOSP, in the releases of Android 11 to 15. We also ran
it on an API 35 emulator. An app with the public key read a file in our
private folder. No right in the lineage turns this off. No later release
can close it.

Design B would also leave API 24 to 27 on the public key for good.
[Google advises][v3] against a key change on Android 12 and lower.

[v3]: https://source.android.com/docs/security/features/apksigning/v3

With design A, the same app gets a `SecurityException`. We ran that on
API 35 too.

### The server holds the password

Releases run without the owner. That is the owner's reason.

`RELEASE_KEY_PASSWORD_COMMAND` names an executable. The release script
runs it and reads the password from its output. This repo does not say
where the password lives. The guide for the server is in the my-home
repo. The owner's own copy stays out of the server's reach.

The script runs the command before the build. It signs an empty APK to
prove that the password opens the key. A wrong password then costs
seconds, and not a whole build.

The password goes to `apksigner` through a pipe. It never enters a
command line, the environment, a file or a log.

**The price is plain.** Any process in that account can sign at any
time. It can also copy the key file together with its password. The
checks below find mistakes and broken tools. They do not stop an agent
in that account.

**What the move still buys.** Nobody outside the server can sign an
update. Today everyone can.

We compared three places:

| Place | What an agent on the server can do |
| --- | --- |
| A password typed at each release | capture it, or swap the APK, during a release |
| A password the server fetches | sign anything at any time |
| A CI secret | sign through any workflow it can push |

We rejected the typed password. It stops an agent from signing alone.
But then each release waits for the owner. The prompt stays for the
owner's own steps, and for a machine with no command.

### The scripts fail closed

`signing/` holds the certificate's fingerprint and the checksums of
`apksigner`. Both are public.

- The script refuses to start without the key file and both of those.
- It calls `apksigner` 37.0.0 by its full path. It compares the
  checksums before and after it gets the password.
- It hashes the built APK before and after it signs.
- It reads the signer back for API 24 to 27, and for API 28 and later.
  It refuses any second signer and any lineage.
- It uploads only the file it signed and checked.
- **GitHub gets a draft first.** The script downloads the APK from the
  draft. It checks the checksum and the signer, and only then publishes.
  A failed check leaves a draft that no user sees.

Gradle still signs with the public key. No test build can pass the
check.

These stay open:

- Anyone who controls that account can change the script itself.
- An APK swapped during the build, before the first hash.
- Tools that were already bad when `adopt` recorded them.

Signing on a machine that no agent uses would close the first one. We do
not do that today.

## Alternatives we rejected

- Keep the public key. Only the owner's care would stop a fake update.
- Let Gradle sign the release. Every build would then need the key.
- Raise `minSdk` to 28. The new key already covers API 24 to 27.

## Consequences

- **One reinstall per phone.** It deletes what the app keeps to itself.
  [The guide](../guides/keep-the-release-key.md#what-the-uninstall-deletes)
  lists it. The notes in the vault stay.
- **Text can wait where no screen lists it.** The guide says where to
  look before the uninstall.
- **A lost key ends the updates.** Every phone would reinstall again.
  The owner keeps two copies of the key and of the password.
- A phone stays exposed until it runs a release with the new key.
- A test build no longer installs over a release.
- A move to other build tools is a change in git. Someone bumps the
  version in the script and runs `record-tools`.
