# A private key signs the releases

- **Status:** proposed. The owner has not picked design A or design B.
- **Date:** 2027-01-02
- **Amends:** 20261121-one-script-runs-a-release

## Context

Android takes an update only when its signer matches the installed app.
Every release up to 1.5.3 carries the signature of the debug key that
`expo prebuild` writes. That key ships in the `expo` npm package, with a
password everyone knows. The check then means nothing. Anyone can sign
an APK that the phone takes as the next version. That APK could read the
app's saved data.

The releases need a key that only the owner has. We know two ways to
move the phones to it, and this record holds both. We thought that the
second one cost nothing. A security review found a cost, and the next
section has it.

## A key change leaves the public key a way in

Android can change an app's key through a normal update. The old key
signs a small file, the lineage, that names the new key. Every later
release carries the lineage.

**On Android 11 and later, an app that the public key signed can then
run code inside ours.** Three facts add up to that:

1. `checkSignatures` compares the signers of two apps. Say they differ,
   and one app has a lineage. Android then compares the **oldest**
   certificate in that lineage. Ours is the public key.
2. An app may start instrumentation in another app when
   `checkSignatures` says that the two match.
3. Instrumentation runs with the target app's user id. It can read the
   app's private files.

We read this in AOSP, `frameworks/base`, in the release branches of
Android 11 to 15. `checkSignaturesInternal` holds the first fact.
Android 11 has it in `PackageManagerService.java`. Android 15 has it in
`ComputerEngine.java`. `startInstrumentation` holds the second fact, in
`ActivityManagerService.java`.

We updated 1.5.2 on an API 35 emulator and tried it. An app with a
stranger's key got a `SecurityException`. An app with the public key ran
with our app's user id. It read a file in our private folder.

Who can start it depends on the version:

| Android | Who can start instrumentation | How we know |
| --- | --- | --- |
| 14 and later | only `adb` or root | the source, and a run on API 35 |
| 11 to 13 | any installed app | the source only, not run |

No right in the lineage turns this off. No later release can close it,
because each one carries the same lineage. Today's releases are no
better, since the public key is their only signer.

[Google's page on the v3 signature][v3] advises against a key change on
Android 12 and lower. It also says that `checkSignatures` returns the
newest signature from Android 13. Our run on API 35 shows that the
oldest one still matches.

[v3]: https://source.android.com/docs/security/features/apksigning/v3

## The open decision

**Design A: a new key and one reinstall.** The private key signs alone,
with no lineage. The phone refuses the release as an update, so the
owner uninstalls the app and installs it again.

**Design B: a key change as a normal update.** The public key signs a
lineage once, and every release carries it.

| | A: reinstall | B: update |
| --- | --- | --- |
| The owner's work | one reinstall per phone | none |
| What a phone loses | settings, sync token, folder grant, unsent work | nothing |
| The public key afterwards | no rights at all | can start instrumentation, and holds the app's own permission |
| API 24 to 27 | protected | keep the public key, and stay exposed |
| Later releases | the private key signs, nothing else | must carry the lineage for good |
| Going back | no way to B for a phone that took A | A is still possible, with a reinstall |
| What ran | not run as a whole | API 35 only |

[The guide](../guides/keep-the-release-key.md#draft-reinstall-the-app-with-the-new-key)
has draft steps for the reinstall in design A. The scripts follow design
B until the owner picks. Both designs need the rest of this record.

### What design B would fix in place

**The public key keeps two rights.** A lineage lists what the old key
may still do. The update needs `installed data` and `permission`. The
app declares a signature permission of its own, which AndroidX adds.
Without the `permission` right, Android refuses the update with
`INSTALL_FAILED_DUPLICATE_PERMISSION`.

With that right, another app that the public key signed can hold this
app's own permission. From API 33 Android guards the same receivers by
itself. Below that, such an app could send them a broadcast.

We turn off `shared uid` and `auth`, which the app does not use.
`rollback` must stay off. With it on, the phone takes the public key
back, and the move achieves nothing.

**The key change starts at API 28.** `apksigner` starts it at API 33
unless told otherwise. Phones from API 28 to 32 would then keep the
public key until a later release lowers the start. We pass
`--rotation-min-sdk-version 28`, the lowest value that Android has a
signature block for.

The start can move down later, and never up. A phone that took the
private key would refuse a release that shows it the public one. A start
at 33 keeps a choice open that a start at 28 does not. We proved
28 on API 35 only. Prove it on API 28 and 32 before a phone on those
versions takes it.

## What both designs share

### The key is a file, and the owner types its password

`scripts/release.sh` builds on the owner's build server. Agents run
there in the same account. We compared places by what such an agent
could do.

| Place | What an agent there can do |
| --- | --- |
| A file, and a password typed at release time | capture the password, or get its own APK signed, during a release |
| A file, and a password the machine fetches | sign anything at any time |
| A file on a USB stick, and a typed password | the same as the first, while the stick is in |
| A CI secret | sign through any workflow it can push |

We take the first. A machine that fetches the password with no person
there hands it to every process in that account. `RELEASE_KEYSTORE` can
name a file on a stick, so the owner can move to the third at any time.

The script reads the password from the terminal and passes it to
`apksigner` through a pipe. It never enters a command line, the
environment, a file or a log.

### What an agent in the same account can still do

The typed password stops an agent from signing **alone**. It does not
make the build server safe to type on. An agent in that account can:

- **capture the password.** It changes a tool that sees what the owner
  types, such as the shell, Java or the release script. With the
  password it can copy the key file and sign anything.
- **get its own APK signed.** It swaps the built APK before the script
  reads it, and the owner signs the wrong one.

The scripts close the cheap ways to do that:

- They call `apksigner` by its full path in build tools 37.0.0. A newer
  folder beside it changes nothing.
- `signing/apksigner.sha256` records the checksums of `apksigner` and
  its jar. The script compares them before the prompt, and again after
  the owner typed the password.
- The script hashes the built APK before the prompt, after the password
  and after it signed. A change stops the run.
- `release.sh` keeps the signed APK in a folder of its own. It reads the
  signer and compares the checksum before the push, and again just
  before the upload. It uploads that file only.
- It downloads the release, and checks the checksum and the signer.
- It refuses when git has an order to ignore changes to a file. Before,
  such a file left `git status` clean.

These stay open:

- A changed shell, terminal, Java, or copy of the script itself. Any
  check in the script runs on the machine that the agent changed.
- An APK swapped during the build, before the first hash.
- A swap in the moment between a check and the command that reads the
  file. For the upload, the check of the download finds it. By then the
  release is live.
- Tools that were already bad when `adopt` recorded them. Compare the
  checksums with another machine's.
- A release that an agent makes itself with the owner's GitHub login. It
  cannot carry the private key's signature.

**What would close them.** The owner could sign on another machine that
no agent uses. That ends the capture of the password. The swap ends only
if that machine also builds the APK, or compares it with a build of its
own. A hardware key stops anyone from copying the key, and one with a
keypad hides the PIN from the server. It still signs a swapped APK. We
do neither today.

### The script fails closed

`signing/` holds the certificate's fingerprint, the checksums of
`apksigner` and, in design B, the lineage. Its files are public. The
lineage holds two certificates, their rights and one signature, and no
private key.

`scripts/release-signing.sh` refuses to start without the key file and
those files. After it signs, it reads the signer back from the APK. It
refuses any signer but the one in `signing/`. In design B it also
refuses an APK that an older phone could not install. There it refuses a
lineage that differs from ours too.

Gradle still signs with the public key. Test builds keep that signature,
so no test build can pass the check.

## Alternatives we rejected

- Keep the public key. Only the owner's care would stop a fake update.
- Let Gradle sign the release. Every build would then need the key.
- Raise `minSdk` to 28. That drops phones to fix a risk they can avoid.

## Consequences

- **An agent cannot release alone.** The owner types the password after
  the build, for a rehearsal too.
- **A lost key ends the updates.** Phones would need a reinstall. The
  owner keeps two copies, and `try-key` tests each one.
- A phone stays exposed until it takes a release with the new key.
- A move to other build tools is a change in git. It bumps the version
  in the script, and the owner runs `record-tools`.
- A test build no longer installs over a release. The proof of an update
  from a published APK signs a copy of it with the public key.
- In design B, every later release must carry the lineage. A phone that
  skips from 1.5.3 or earlier refuses a release without it.
